import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { after, before, describe, test } from 'node:test';

import { Nibify, NibifyError, type NibifyMessage, type OnMessage } from '../src/index.ts';
import { KEY, OTHER_KEY, message, nowSeconds, sign } from './support.ts';

const BODY = JSON.stringify(message());

function post(
  body: string,
  headers: Record<string, string> = { 'nibify-signature': sign(body) },
): Request {
  return new Request('https://agent.example/nibify', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'nibify-message-id': message().id, ...headers },
    body,
  });
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof NibifyError);
    return error.code;
  }
  assert.fail('verified');
}

describe('verify', () => {
  const nibify = new Nibify({ key: KEY, fetch: globalThis.fetch });

  test('a message signed as the backend signs it comes back typed', async () => {
    const received: NibifyMessage = await nibify.verify(BODY, sign(BODY));
    assert.equal(received.conversation.reference, 'cnv_01JF3Q8M2Z7K');
  });

  test('refuses what the backend did not sign with this key, now', async () => {
    assert.equal(await codeOf(nibify.verify(BODY, undefined)), 'signature_missing');
    assert.equal(await codeOf(nibify.verify(BODY, 'v1=abc')), 'signature_malformed');
    assert.equal(await codeOf(nibify.verify(BODY, sign(BODY, OTHER_KEY))), 'signature_mismatch');
    assert.equal(
      await codeOf(nibify.verify(BODY.replace('Kiwi', 'Kiwy'), sign(BODY))),
      'signature_mismatch',
    );
    assert.equal(
      await codeOf(nibify.verify(BODY, sign(BODY, KEY, nowSeconds() - 301))),
      'signature_expired',
    );
    assert.equal(
      await codeOf(nibify.verify('{"nope":true}', sign('{"nope":true}'))),
      'message_invalid',
    );
  });

  test('accepts a signature within 300 s either way', async () => {
    await nibify.verify(BODY, sign(BODY, KEY, nowSeconds() - 299));
    await nibify.verify(BODY, sign(BODY, KEY, nowSeconds() + 299));
  });

  test('without the key there is nothing to verify with, and the client says so', async () => {
    const callerOnly = new Nibify({ fetch: globalThis.fetch });
    assert.equal(callerOnly.verifies, false);
    assert.throws(() => callerOnly.handler(() => undefined), { code: 'missing_key' });
    assert.throws(() => callerOnly.nodeHandler(() => undefined), { code: 'missing_key' });
    assert.equal(await codeOf((async () => callerOnly.verify(BODY, sign(BODY)))()), 'missing_key');
  });
});

describe('handler', () => {
  const nibify = new Nibify({ key: KEY, fetch: globalThis.fetch });

  test('a reply answers 200 with { text }', async () => {
    const handle = nibify.handler((received) => `Got: ${received.text ?? ''}`);
    const response = await handle(post(BODY));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: 'Got: Pay the Kiwi Studio invoice' });
  });

  test('{ text } answers 200 too, and nothing answers 202 with an empty body', async () => {
    const withText = await nibify.handler(() => ({ text: 'Done.' }))(post(BODY));
    assert.deepEqual(await withText.json(), { text: 'Done.' });

    const later = await nibify.handler(async () => undefined)(post(BODY));
    assert.equal(later.status, 202);
    assert.equal(await later.text(), '');
  });

  test('a bad signature answers 401 and never reaches your function', async () => {
    let calls = 0;
    const handle = nibify.handler(() => {
      calls++;
    });
    const response = await handle(post(BODY, { 'nibify-signature': sign(BODY, OTHER_KEY) }));
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: {
        code: 'signature_mismatch',
        message:
          "No v1 signature matches: either the body is not the bytes that were sent, or the key is not this assistant's current one.",
      },
    });
    assert.equal(calls, 0);
  });

  test('only POST', async () => {
    const response = await nibify.handler(() => undefined)(
      new Request('https://agent.example/nibify'),
    );
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'POST');
  });

  test('a retry of the same Nibify-Message-Id runs your function once and gets the same answer', async () => {
    let calls = 0;
    const handle = nibify.handler(async () => {
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return `answer ${calls}`;
    });
    const body = JSON.stringify(message({ id: 'msg_retry' }));
    const headers = { 'nibify-message-id': 'msg_retry' };

    const [first, concurrent] = await Promise.all([
      handle(post(body, { ...headers, 'nibify-signature': sign(body) })),
      handle(post(body, { ...headers, 'nibify-signature': sign(body) })),
    ]);
    const later = await handle(post(body, { ...headers, 'nibify-signature': sign(body) }));

    assert.equal(calls, 1);
    for (const response of [first, concurrent, later]) {
      assert.deepEqual(await response.json(), { text: 'answer 1' });
    }
  });

  test('a throw answers 500, is reported, and the retry runs your function again', async () => {
    const reported: unknown[] = [];
    let calls = 0;
    const handle = nibify.handler(
      () => {
        calls++;
        if (calls === 1) throw new Error('database down');
        return 'Recovered.';
      },
      { onError: (error) => reported.push(error) },
    );
    const body = JSON.stringify(message({ id: 'msg_throw' }));
    const headers = { 'nibify-message-id': 'msg_throw' };

    const failed = await handle(post(body, { ...headers, 'nibify-signature': sign(body) }));
    const retried = await handle(post(body, { ...headers, 'nibify-signature': sign(body) }));

    assert.equal(failed.status, 500);
    assert.equal((reported[0] as Error).message, 'database down');
    assert.deepEqual(await retried.json(), { text: 'Recovered.' });
    assert.equal(calls, 2);
  });
});

describe('nodeHandler', () => {
  let server: Server;
  let url: string;
  const seen: NibifyMessage[] = [];
  const onMessage: OnMessage = (received) => {
    seen.push(received);
    return received.kind === 'decision' ? undefined : 'Noted.';
  };

  before(async () => {
    const nibify = new Nibify({ key: KEY, fetch: globalThis.fetch });
    server = createServer((req, res) => void nibify.nodeHandler(onMessage)(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });

  after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  test('answers a real POST the way the backend reads it', async () => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'nibify-signature': sign(BODY), 'nibify-message-id': message().id },
      body: BODY,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: 'Noted.' });
    assert.equal(seen.at(-1)?.person.email, 'giulia@arcadia.it');
  });

  test('answers 202 to a decision handled later, and 401 to an unsigned body', async () => {
    const body = JSON.stringify(message({ id: 'msg_decision', kind: 'decision', text: null }));
    const decision = await fetch(url, {
      method: 'POST',
      headers: { 'nibify-signature': sign(body), 'nibify-message-id': 'msg_decision' },
      body,
    });
    assert.equal(decision.status, 202);

    const unsigned = await fetch(url, { method: 'POST', body: BODY });
    assert.equal(unsigned.status, 401);
  });

  test('takes a raw body a parser already read, and refuses a parsed one', async () => {
    const nibify = new Nibify({ key: KEY, fetch: globalThis.fetch });
    const reported: unknown[] = [];
    const handle = nibify.nodeHandler(() => 'ok', { onError: (error) => reported.push(error) });
    const response = () => {
      const written: { statusCode: number; body?: string | undefined } = { statusCode: 0 };
      return {
        written,
        res: {
          get statusCode() {
            return written.statusCode;
          },
          set statusCode(status: number) {
            written.statusCode = status;
          },
          setHeader: () => undefined,
          end: (body?: string) => {
            written.body = body;
          },
        },
      };
    };
    const empty: AsyncIterable<Uint8Array> = { async *[Symbol.asyncIterator]() {} };
    const headers = { 'nibify-signature': sign(BODY), 'nibify-message-id': 'msg_raw' };

    const raw = response();
    await handle(
      Object.assign(empty, { method: 'POST', headers, body: new TextEncoder().encode(BODY) }),
      raw.res,
    );
    assert.equal(raw.written.statusCode, 200);

    const parsed = response();
    await handle(
      Object.assign(empty, { method: 'POST', headers, body: JSON.parse(BODY) as unknown }),
      parsed.res,
    );
    assert.equal(parsed.written.statusCode, 500);
    assert.equal((reported[0] as NibifyError).code, 'signature_body_not_raw');
  });
});

test('verifies and answers with Web Crypto alone, no Node builtin, no Buffer, no process', async () => {
  const script = fileURLToPath(new URL('./fixtures/web-crypto-only.ts', import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [script]);
  const src = new URL('../src/', import.meta.url);
  for (const file of await readdir(src, { recursive: true })) {
    if (!file.endsWith('.ts')) continue;
    assert.doesNotMatch(await readFile(new URL(file, src), 'utf8'), /\bBuffer\b/, file);
  }
  assert.deepEqual(JSON.parse(stdout), {
    process: 'undefined',
    valid: 200,
    altered: 401,
    expired: 401,
  });
});
