/** The `Nibify` client: one setting, the assistant's key; the three tools; uploads; the waiting `ask`; the handler. */
import { NibifyError } from './errors.ts';
import type {
  AskArguments,
  NibifyMessage,
  NotifyArguments,
  UnmetArguments,
} from './generated/contracts.ts';
import {
  fetchHandler,
  nodeHandler,
  Receiver,
  type HandlerOptions,
  type NodeRequest,
  type NodeResponse,
  type OnMessage,
} from './receive.ts';
import { backoff, sleep, Transport } from './transport.ts';

export const NIBIFY_MCP_URL = 'https://mcp.nibify.app';

export const IDEMPOTENCY_KEY_META = 'app.nibify/idempotencyKey';
export const GATE_META = 'app.nibify/gate';

/** The longest `?wait=` Nibify holds a `GET /asks/{id}` for. */
export const MAX_WAIT_SECONDS = 30;

/** Past `wait`, a long poll with no answer is a connection that died quietly. */
const LONG_POLL_GRACE_MS = 15_000;

export interface NibifyOptions {
  /** The assistant's key, `nbm_…`. Falls back to `NIBIFY_KEY`. */
  key?: string;
  /** For staging and local only. Defaults to `https://mcp.nibify.app`. */
  url?: string;
  /**
   * Used for every call. Without a key, it must add the credential itself, for example through
   * a proxy that injects it; the client then calls Nibify but cannot verify what Nibify sends.
   */
  fetch?: typeof fetch;
}

export interface CallOptions {
  signal?: AbortSignal;
}

export interface AskOptions extends CallOptions {
  /** The same key within 24 hours returns the same card. Defaults to a fresh one per call, kept across its retries. */
  idempotencyKey?: string;
  /** With `tool`: this `ask` is your code's own gate before running the tool. HTTP assistants only. */
  gate?: boolean;
}

export interface WaitOptions {
  /** Milliseconds to wait before resolving with the `open` state. Left out, it waits as long as the card stays open. */
  timeout?: number;
  signal?: AbortSignal;
}

export type FieldValue = NonNullable<Decision['fields'][string]>;

export type Decision = NonNullable<NibifyMessage['decision']>;

/** ADR-0051 §4. `approved` means nobody confirms that tool: no decision will follow. */
export interface AskResult {
  nibify: 1;
  ask: string;
  status: 'sent' | 'waiting_for_setup' | 'approved';
  message: string;
}

export interface NotifyResult {
  nibify: 1;
  status: 'sent';
  as: 'reply' | 'card';
  message: string;
}

export interface UnmetResult {
  nibify: 1;
  status: 'recorded';
  message: string;
}

/** What `POST /files` answers: `file` is the id to pass in `files`, kept a day unless a `notify` or an `ask` uses it. */
export interface UploadedFile {
  nibify: 1;
  file: string;
  name: string;
  /** Read from the bytes, whatever you declared. */
  mediaType: string;
  size: number;
  expiresAt: string;
}

/** The bytes of a file: a `Blob` (a `File` too), an `ArrayBuffer` or any typed array, Node’s included. */
export type FileData = Blob | ArrayBuffer | ArrayBufferView;

export interface UploadOptions extends CallOptions {
  /** The file name people see. */
  name: string;
  /** Defaults to the `Blob`'s own type, or `application/octet-stream`. Nibify reads the type from the bytes. */
  mediaType?: string;
}

export type FileReference = NonNullable<NotifyArguments['files']>[number];

/**
 * A file in `files` of `ask` and `notify`: a reference as the contract has it, an id, what
 * `uploadFile` returned, or bytes the client uploads first.
 */
export type FileInput =
  FileReference | string | UploadedFile | { data: FileData; name: string; mediaType?: string };

export type AskInput = Omit<AskArguments, 'files'> & { files?: FileInput[] };
export type NotifyInput = Omit<NotifyArguments, 'files'> & { files?: FileInput[] };

/** At most 20 MB a file (PRD § I file e la conservazione). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export type AskState =
  | { nibify: 1; ask: string; status: 'open' }
  | { nibify: 1; ask: string; status: 'closed'; decision: Decision };

export class Nibify {
  readonly url: string;
  readonly #transport: Transport;
  readonly #receiver: Receiver | undefined;

  constructor(options: NibifyOptions = {}) {
    const key = options.key ?? globalThis.process?.env?.NIBIFY_KEY;
    if (!key && !options.fetch) {
      throw new NibifyError({
        status: null,
        code: 'missing_key',
        message:
          "No key: set NIBIFY_KEY to the assistant's key, or pass a `fetch` that adds it to every call.",
      });
    }
    if (key && !key.startsWith('nbm_')) {
      throw new NibifyError({
        status: null,
        code: 'invalid_key',
        message: "An assistant's key starts with nbm_. Copy it again from the console.",
      });
    }
    this.url = (options.url ?? NIBIFY_MCP_URL).replace(/\/+$/, '');
    this.#transport = new Transport({
      url: this.url,
      key,
      fetch: options.fetch ?? globalThis.fetch.bind(globalThis),
    });
    this.#receiver = key ? new Receiver(key) : undefined;
  }

  /** Whether this client can verify the messages Nibify sends: only with the key. */
  get verifies(): boolean {
    return this.#receiver !== undefined;
  }

  /** Returns at once with the card's id; the decision comes later as a message, or through `waitForDecision`. */
  async ask(input: AskInput, options: AskOptions = {}): Promise<AskResult> {
    const { files, ...rest } = input;
    const args: AskArguments = { ...rest, ...(await this.#files(files, options.signal)) };
    const meta: Record<string, unknown> = {
      [IDEMPOTENCY_KEY_META]: options.idempotencyKey ?? globalThis.crypto.randomUUID(),
    };
    if (options.gate) meta[GATE_META] = true;
    return (await this.#transport.callTool({
      name: 'ask',
      arguments: args,
      meta,
      retry: true,
      signal: options.signal,
    })) as unknown as AskResult;
  }

  /** Never retried: Nibify does not deduplicate `notify`, so a retry could tell people twice. */
  async notify(input: NotifyInput, options: CallOptions = {}): Promise<NotifyResult> {
    const { files, ...rest } = input;
    const args: NotifyArguments = { ...rest, ...(await this.#files(files, options.signal)) };
    return (await this.#transport.callTool({
      name: 'notify',
      arguments: args,
      meta: {},
      retry: false,
      signal: options.signal,
    })) as unknown as NotifyResult;
  }

  async unmet(args: UnmetArguments, options: CallOptions = {}): Promise<UnmetResult> {
    return (await this.#transport.callTool({
      name: 'unmet',
      arguments: args,
      meta: {},
      retry: true,
      signal: options.signal,
    })) as unknown as UnmetResult;
  }

  /**
   * Uploads a file for a later `ask` or `notify`, by its id. Nibify refuses one over 20 MB or
   * outside the families with `file_rejected`.
   */
  async uploadFile(data: FileData, options: UploadOptions): Promise<UploadedFile> {
    const body = bytesOf(data);
    const size = body instanceof Blob ? body.size : body.byteLength;
    if (size > MAX_FILE_BYTES) {
      throw new NibifyError({
        status: null,
        code: 'file_rejected',
        message: `${options.name} is larger than 20 MB.`,
      });
    }
    const mediaType =
      options.mediaType ||
      (body instanceof Blob && body.type ? body.type : 'application/octet-stream');
    const uploaded = await this.#transport.upload({
      name: options.name,
      mediaType,
      body,
      signal: options.signal,
    });
    if (!isUploadedFile(uploaded)) {
      throw new NibifyError({
        status: 201,
        code: 'protocol_error',
        message: 'POST /files answered with something that is not an uploaded file',
      });
    }
    return uploaded;
  }

  /** Every file as the contract takes it, uploading the bytes given inline first. */
  async #files(
    files: FileInput[] | undefined,
    signal: AbortSignal | undefined,
  ): Promise<{ files?: FileReference[] }> {
    if (files === undefined) return {};
    const references: FileReference[] = [];
    for (const file of files) {
      if (typeof file === 'string') references.push({ file });
      else if ('data' in file) {
        const { file: id } = await this.uploadFile(file.data, {
          name: file.name,
          ...(file.mediaType ? { mediaType: file.mediaType } : {}),
          ...(signal ? { signal } : {}),
        });
        references.push({ file: id });
      } else if ('nibify' in file) references.push({ file: file.file });
      else references.push(file);
    }
    return { files: references };
  }

  /**
   * One `GET /asks/{id}?wait=` after another until the card closes. A timeout resolves with
   * the `open` state; an aborted `signal` rejects with its reason.
   */
  async waitForDecision(ask: string, options: WaitOptions = {}): Promise<AskState> {
    const { signal } = options;
    const deadline = options.timeout === undefined ? Infinity : Date.now() + options.timeout;
    const open: AskState = { nibify: 1, ask, status: 'open' };

    for (let failures = 0; ;) {
      signal?.throwIfAborted();
      const remaining = deadline - Date.now();
      if (remaining <= 0) return open;

      const waitSeconds = Math.max(1, Math.min(MAX_WAIT_SECONDS, Math.ceil(remaining / 1000)));
      const cutoff = AbortSignal.timeout(
        Math.min(remaining, waitSeconds * 1000 + LONG_POLL_GRACE_MS),
      );
      try {
        const state = await this.#transport.getAsk(
          ask,
          waitSeconds,
          signal ? AbortSignal.any([signal, cutoff]) : cutoff,
        );
        if (!isAskState(state, ask)) {
          throw new NibifyError({
            status: 200,
            code: 'protocol_error',
            message: `GET /asks/${ask} answered with something that is not the state of an ask`,
          });
        }
        if (state.status === 'closed') return state;
        failures = 0;
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        if (deadline - Date.now() <= 0) return open;
        const transient =
          cutoff.aborted ||
          (error instanceof NibifyError &&
            (error.status === null || error.status === 429 || error.status >= 500));
        if (!transient) throw error;
        const delay =
          error instanceof NibifyError && error.retryAfterSeconds !== undefined
            ? error.retryAfterSeconds * 1000
            : backoff(failures);
        failures++;
        await sleep(Math.min(delay, Math.max(0, deadline - Date.now())), signal);
      }
    }
  }

  /** Verifies one message from Nibify and returns it; rejects with a `NibifyError` naming why not. */
  verify(body: string, signature: string | null | undefined): Promise<NibifyMessage> {
    return this.#receiverOrThrow().verify(body, signature);
  }

  /** A `fetch`-style handler for an HTTP agent: `(request: Request) => Promise<Response>`. */
  handler(onMessage: OnMessage, options?: HandlerOptions): (request: Request) => Promise<Response> {
    return fetchHandler(this.#receiverOrThrow(), onMessage, options);
  }

  /** The same handler as a Node `(req, res)` listener. */
  nodeHandler(
    onMessage: OnMessage,
    options?: HandlerOptions,
  ): (req: NodeRequest, res: NodeResponse) => Promise<void> {
    return nodeHandler(this.#receiverOrThrow(), onMessage, options);
  }

  #receiverOrThrow(): Receiver {
    if (this.#receiver) return this.#receiver;
    throw new NibifyError({
      status: null,
      code: 'missing_key',
      message:
        "Without the assistant's key the client cannot verify what Nibify sends: it only calls. Set NIBIFY_KEY to receive messages.",
    });
  }
}

function bytesOf(data: FileData): Blob | Uint8Array<ArrayBuffer> {
  if (data instanceof Blob) return data;
  const view =
    data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  // A copy: `fetch` wants an `ArrayBuffer`, and a view may sit on a `SharedArrayBuffer`.
  return new Uint8Array(view);
}

function isUploadedFile(value: unknown): value is UploadedFile {
  if (value === null || typeof value !== 'object') return false;
  const file = value as Record<string, unknown>;
  return file.nibify === 1 && typeof file.file === 'string' && file.file.startsWith('fil_');
}

function isAskState(value: unknown, ask: string): value is AskState {
  if (value === null || typeof value !== 'object') return false;
  const state = value as Record<string, unknown>;
  if (state.nibify !== 1 || state.ask !== ask) return false;
  if (state.status === 'open') return true;
  return state.status === 'closed' && typeof state.decision === 'object' && state.decision !== null;
}
