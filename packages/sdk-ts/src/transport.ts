/**
 * The two ways the SDK reaches Nibify: a `tools/call` of the Nibify MCP, in the stateless
 * 2026-07-28 revision, and `GET /asks/{id}`. The credential, the errors and the retries.
 */
import { NibifyError, type ErrorDetail } from './errors.ts';
import { SDK_VERSION } from './version.ts';

export const PROTOCOL_VERSION = '2026-07-28';

const MAX_RETRIES = 3;
const BACKOFF_BASE_MS = 500;
const BACKOFF_CAP_MS = 8_000;

export interface TransportOptions {
  url: string;
  key: string | undefined;
  fetch: typeof fetch;
}

export interface ToolCall {
  name: string;
  arguments: object;
  meta: Record<string, unknown>;
  /** Only for a call Nibify answers the same way twice: a retried `notify` would notify twice. */
  retry: boolean;
  signal?: AbortSignal | undefined;
}

export interface Upload {
  name: string;
  mediaType: string;
  body: Blob | Uint8Array<ArrayBuffer>;
  signal?: AbortSignal | undefined;
}

interface RpcMessage {
  result?: {
    isError?: boolean;
    content?: { type: string; text?: string }[];
    structuredContent?: Record<string, unknown>;
  };
  error?: { code: number; message: string };
}

export class Transport {
  readonly #options: TransportOptions;
  #nextId = 1;

  constructor(options: TransportOptions) {
    this.#options = { ...options, url: options.url.replace(/\/+$/, '') };
  }

  async callTool(call: ToolCall): Promise<Record<string, unknown>> {
    const init: RequestInit = {
      method: 'POST',
      headers: {
        ...this.#authorization(),
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': PROTOCOL_VERSION,
        'mcp-method': 'tools/call',
        'mcp-name': call.name,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: this.#nextId++,
        method: 'tools/call',
        params: {
          name: call.name,
          arguments: call.arguments,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
            'io.modelcontextprotocol/clientInfo': { name: '@nibify/sdk', version: SDK_VERSION },
            'io.modelcontextprotocol/clientCapabilities': {},
            ...call.meta,
          },
        },
      }),
      ...(call.signal ? { signal: call.signal } : {}),
    };

    for (let attempt = 0; ; attempt++) {
      const retriesLeft = call.retry && attempt < MAX_RETRIES;
      let outcome: Record<string, unknown> | NibifyError;
      try {
        outcome = await this.#toolResult(await this.#send(`${this.#options.url}/`, init), call);
      } catch (error) {
        if (call.signal?.aborted) throw call.signal.reason;
        if (!(error instanceof NibifyError)) throw error;
        outcome = error;
      }
      if (!(outcome instanceof NibifyError)) return outcome;
      if (!retriesLeft || !isTransient(outcome)) throw outcome;
      await sleep(
        outcome.retryAfterSeconds !== undefined
          ? outcome.retryAfterSeconds * 1000
          : backoff(attempt),
        call.signal,
      );
    }
  }

  /** `POST /files`: the bytes, retried after a network failure, a `5xx` or a `429`. */
  async upload(upload: Upload): Promise<unknown> {
    const init: RequestInit = {
      method: 'POST',
      headers: {
        ...this.#authorization(),
        'content-type': upload.mediaType,
        'nibify-file-name': encodeURIComponent(upload.name),
        accept: 'application/json',
      },
      body: upload.body,
      ...(upload.signal ? { signal: upload.signal } : {}),
    };
    for (let attempt = 0; ; attempt++) {
      let outcome: unknown;
      try {
        const response = await this.#send(`${this.#options.url}/files`, init);
        outcome = response.ok ? await response.json() : await httpErrorOf(response);
      } catch (error) {
        if (upload.signal?.aborted) throw upload.signal.reason;
        if (!(error instanceof NibifyError)) throw error;
        outcome = error;
      }
      if (!(outcome instanceof NibifyError)) return outcome;
      if (attempt >= MAX_RETRIES || !isTransient(outcome)) throw outcome;
      await sleep(
        outcome.retryAfterSeconds !== undefined
          ? outcome.retryAfterSeconds * 1000
          : backoff(attempt),
        upload.signal,
      );
    }
  }

  /** One long poll. A failure to reach Nibify is a `NibifyError` with `status: null`. */
  async getAsk(id: string, waitSeconds: number, signal: AbortSignal): Promise<unknown> {
    const url = `${this.#options.url}/asks/${encodeURIComponent(id)}?wait=${waitSeconds}`;
    const response = await this.#send(url, {
      method: 'GET',
      headers: { ...this.#authorization(), accept: 'application/json' },
      signal,
    });
    if (!response.ok) throw await httpErrorOf(response);
    return response.json();
  }

  #authorization(): Record<string, string> {
    return this.#options.key ? { authorization: `Bearer ${this.#options.key}` } : {};
  }

  async #send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.#options.fetch(url, init);
    } catch (cause) {
      if (init.signal?.aborted) throw init.signal.reason;
      throw new NibifyError({
        status: null,
        code: 'network_error',
        message: `${init.method} ${new URL(url).pathname} did not reach Nibify`,
        cause,
      });
    }
  }

  async #toolResult(response: Response, call: ToolCall): Promise<Record<string, unknown>> {
    if (!response.ok) throw await httpErrorOf(response);
    const message = await rpcMessageOf(response);
    if (message?.error) {
      throw new NibifyError({
        status: response.status,
        code: 'protocol_error',
        message: message.error.message,
      });
    }
    const result = message?.result;
    if (!result) {
      throw new NibifyError({
        status: response.status,
        code: 'protocol_error',
        message: `tools/call ${call.name} came back without a result`,
      });
    }
    if (result.isError) throw toolErrorOf(result, response.status);
    if (!result.structuredContent) {
      throw new NibifyError({
        status: response.status,
        code: 'protocol_error',
        message: `tools/call ${call.name} came back without structuredContent`,
      });
    }
    return result.structuredContent;
  }
}

function isTransient(error: NibifyError): boolean {
  return (
    error.code === 'network_error' ||
    error.code === 'rate_limited' ||
    (error.status !== null && (error.status === 429 || error.status >= 500))
  );
}

async function rpcMessageOf(response: Response): Promise<RpcMessage | null> {
  const text = await response.text();
  if (text === '') return null;
  try {
    if (!(response.headers.get('content-type') ?? '').includes('text/event-stream')) {
      return JSON.parse(text) as RpcMessage;
    }
    const events = text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice('data:'.length).trim())
      .filter((data) => data !== '');
    const last = events.at(-1);
    return last === undefined ? null : (JSON.parse(last) as RpcMessage);
  } catch (cause) {
    throw new NibifyError({
      status: response.status,
      code: 'protocol_error',
      message: 'Nibify answered with something that is not JSON-RPC',
      cause,
    });
  }
}

function toolErrorOf(result: NonNullable<RpcMessage['result']>, status: number): NibifyError {
  const error = (result.structuredContent?.error ?? {}) as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
    retryAfterSeconds?: unknown;
  };
  const text = result.content?.find((part) => part.type === 'text')?.text;
  return new NibifyError({
    status,
    code: typeof error.code === 'string' ? error.code : 'tool_error',
    message: typeof error.message === 'string' ? error.message : (text ?? 'The tool failed.'),
    ...(Array.isArray(error.details) ? { details: error.details as ErrorDetail[] } : {}),
    ...(typeof error.retryAfterSeconds === 'number'
      ? { retryAfterSeconds: error.retryAfterSeconds }
      : {}),
  });
}

async function httpErrorOf(response: Response): Promise<NibifyError> {
  const text = await response.text().catch(() => '');
  let body: { error?: unknown } | undefined;
  try {
    body = JSON.parse(text) as { error?: unknown };
  } catch {
    body = undefined;
  }
  // `{ error: { code, message, details } }` from Nibify, or a JSON-RPC error with a numeric code.
  const error = (typeof body?.error === 'object' && body.error !== null ? body.error : {}) as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
    retryAfterSeconds?: unknown;
  };
  const retryAfter = Number(response.headers.get('retry-after') ?? error.retryAfterSeconds);
  const retryAfterSeconds = Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter : undefined;
  // One code for a refused credential, whichever of the two endpoints refused it.
  const code =
    response.status === 401
      ? 'invalid_key'
      : typeof error.code === 'string'
        ? error.code
        : `http_${String(response.status)}`;
  return new NibifyError({
    status: response.status,
    code,
    message:
      typeof error.message === 'string'
        ? error.message
        : response.status === 401
          ? "Nibify refused the key. Copy the assistant's key again from the console."
          : `Nibify answered ${response.status} ${response.statusText}`.trim(),
    ...(Array.isArray(error.details) ? { details: error.details as ErrorDetail[] } : {}),
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  });
}

export function backoff(attempt: number): number {
  const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** attempt);
  return ceiling / 2 + Math.random() * (ceiling / 2);
}

export function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
