/**
 * The receiving end of an HTTP agent: verify `Nibify-Signature`, hand each message to your
 * function once per `Nibify-Message-Id`, answer `200` with `{ text }` or `202`. ADR-0050 §3–§4.
 */
import { NibifyError } from './errors.ts';
import type { NibifyMessage } from './generated/contracts.ts';
import { signingKey, verifySignature } from './signature.ts';

/** A reply now (`200`), or nothing and a `notify` later (`202`). */
export type Reply = string | { text: string } | undefined | void;

export type OnMessage = (message: NibifyMessage) => Reply | Promise<Reply>;

export interface HandlerOptions {
  /** What a throw of your function becomes besides a `500`. Defaults to `console.error`. */
  onError?: (error: unknown) => void;
}

export interface Answer {
  status: number;
  /** JSON, or `null` for an empty body. */
  body: string | null;
}

export interface Incoming {
  /** The body exactly as received, before any `JSON.parse`. */
  body: string;
  signature: string | null | undefined;
  messageId: string | null | undefined;
}

/** Enough to keep the answers to the retries of the last few minutes in one process. */
const REMEMBERED_MESSAGES = 10_000;

export class Receiver {
  readonly #signingKey: Promise<Uint8Array>;

  constructor(assistantKey: string) {
    this.#signingKey = signingKey(assistantKey);
  }

  async verify(body: string, signature: string | null | undefined): Promise<NibifyMessage> {
    await verifySignature({ body, signature, signingKey: await this.#signingKey });
    let message: unknown;
    try {
      message = JSON.parse(body);
    } catch (cause) {
      throw new NibifyError({
        status: null,
        code: 'message_invalid',
        message: 'The signed body is not JSON.',
        cause,
      });
    }
    if (!isMessage(message)) {
      throw new NibifyError({
        status: null,
        code: 'message_invalid',
        message: 'The signed body is not a NibifyMessage.',
      });
    }
    return message;
  }

  /**
   * One handler's receiving: a duplicate gets the first delivery's answer, and `onMessage` runs
   * once per `Nibify-Message-Id`, within this process.
   */
  receiving(onMessage: OnMessage): (incoming: Incoming) => Promise<Answer> {
    const answers = new Map<string, Promise<Answer>>();
    return async (incoming) => {
      let message: NibifyMessage;
      try {
        message = await this.verify(incoming.body, incoming.signature);
      } catch (error) {
        if (!(error instanceof NibifyError)) throw error;
        return refusal(error.code === 'message_invalid' ? 400 : 401, error);
      }

      const id = incoming.messageId || message.id;
      const remembered = answers.get(id);
      if (remembered) return remembered;

      const answer = (async () => answerOf(await onMessage(message)))();
      answers.set(id, answer);
      // Swallowed here only: the await below rethrows it.
      answer.catch(() => undefined);
      if (answers.size > REMEMBERED_MESSAGES) {
        const oldest = answers.keys().next().value;
        if (oldest !== undefined) answers.delete(oldest);
      }
      try {
        return await answer;
      } catch (error) {
        answers.delete(id);
        throw error;
      }
    };
  }
}

function answerOf(reply: Reply): Answer {
  if (typeof reply === 'string') return { status: 200, body: JSON.stringify({ text: reply }) };
  if (reply && typeof reply.text === 'string') {
    return { status: 200, body: JSON.stringify({ text: reply.text }) };
  }
  return { status: 202, body: null };
}

function refusal(status: number, error: NibifyError): Answer {
  return {
    status,
    body: JSON.stringify({ error: { code: error.code, message: error.message } }),
  };
}

const AGENT_FAILED: Answer = {
  status: 500,
  body: JSON.stringify({
    error: { code: 'agent_failed', message: 'The agent failed on this message.' },
  }),
};

function isMessage(value: unknown): value is NibifyMessage {
  if (value === null || typeof value !== 'object') return false;
  const { nibify, id, kind, conversation } = value as Record<string, unknown>;
  return (
    nibify === 1 &&
    typeof id === 'string' &&
    typeof kind === 'string' &&
    typeof conversation === 'object' &&
    conversation !== null
  );
}

/** A `fetch`-style handler: Workers, Bun, Deno, Next.js route handlers, Hono. */
export function fetchHandler(
  receiver: Receiver,
  onMessage: OnMessage,
  options: HandlerOptions = {},
): (request: Request) => Promise<Response> {
  const onError = options.onError ?? console.error;
  const receive = receiver.receiving(onMessage);
  return async (request) => {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { allow: 'POST' } });
    }
    let answer: Answer;
    try {
      answer = await receive({
        body: await request.text(),
        signature: request.headers.get('nibify-signature'),
        messageId: request.headers.get('nibify-message-id'),
      });
    } catch (error) {
      onError(error);
      answer = AGENT_FAILED;
    }
    return new Response(answer.body, {
      status: answer.status,
      headers: answer.body === null ? {} : { 'content-type': 'application/json' },
    });
  };
}

/** The part of Node's `IncomingMessage` the handler reads. */
export interface NodeRequest extends AsyncIterable<Uint8Array | string> {
  method?: string | undefined;
  headers: Record<string, string | string[] | undefined>;
  /** Set by a body parser that ran first: a string or bytes are used, a parsed object is refused. */
  body?: unknown;
}

/** The part of Node's `ServerResponse` the handler writes. */
export interface NodeResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(body?: string): unknown;
}

/** A `(req, res)` listener: `node:http`, Express, Fastify's raw request. */
export function nodeHandler(
  receiver: Receiver,
  onMessage: OnMessage,
  options: HandlerOptions = {},
): (req: NodeRequest, res: NodeResponse) => Promise<void> {
  const onError = options.onError ?? console.error;
  const receive = receiver.receiving(onMessage);
  return async (req, res) => {
    const send = ({ status, body }: Answer): void => {
      res.statusCode = status;
      if (body !== null) res.setHeader('content-type', 'application/json');
      res.end(body ?? undefined);
    };
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST');
      return send({ status: 405, body: null });
    }
    try {
      send(
        await receive({
          body: await rawBodyOf(req),
          signature: header(req, 'nibify-signature'),
          messageId: header(req, 'nibify-message-id'),
        }),
      );
    } catch (error) {
      onError(error);
      send(AGENT_FAILED);
    }
  };
}

const decoder = new TextDecoder();

async function rawBodyOf(req: NodeRequest): Promise<string> {
  if (typeof req.body === 'string') return req.body;
  if (req.body instanceof Uint8Array) return decoder.decode(req.body);
  if (req.body !== undefined) {
    throw new NibifyError({
      status: null,
      code: 'signature_body_not_raw',
      message:
        'A body parser read the request first. Mount the Nibify handler before it, or give it the raw body (express.raw()).',
    });
  }
  const chunks: Uint8Array[] = [];
  const encoder = new TextEncoder();
  for await (const chunk of req)
    chunks.push(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
  const bytes = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return decoder.decode(bytes);
}

function header(req: NodeRequest, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}
