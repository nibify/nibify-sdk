import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { NIBIFY_MCP_URL, Nibify, NibifyError, SDK_VERSION } from '../src/index.ts';
import { fakeFetch, json, type Reply } from './fake-fetch.ts';
import { KEY } from './support.ts';

const succeeded =
  (structured: Record<string, unknown>): Reply =>
  (seen) => {
    const { id } = seen.body as { id: number };
    const message = String(structured.message);
    return json(200, {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: message }],
        structuredContent: { nibify: 1, ...structured },
      },
    })(seen);
  };

const toolError =
  (code: string, message: string, extra: Record<string, unknown> = {}): Reply =>
  (seen) =>
    json(200, {
      jsonrpc: '2.0',
      id: (seen.body as { id: number }).id,
      result: {
        isError: true,
        content: [{ type: 'text', text: `${code}: ${message}` }],
        structuredContent: { nibify: 1, error: { code, message, ...extra } },
      },
    })(seen);

const ASKED = {
  ask: 'crd_01',
  status: 'sent',
  message: 'Asked. The answer will come back as a new message from Nibify.',
};

interface Params {
  name: string;
  arguments: Record<string, unknown>;
  _meta: Record<string, unknown>;
}

const paramsOf = (body: unknown): Params => (body as { params: Params }).params;

async function codeOf(promise: Promise<unknown>): Promise<NibifyError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof NibifyError, String(error));
    return error;
  }
  assert.fail('resolved');
}

describe('the client', () => {
  test('reads NIBIFY_KEY and calls https://mcp.nibify.app', async () => {
    const { fetch, seen } = fakeFetch(succeeded({ status: 'recorded', message: 'Recorded.' }));
    process.env.NIBIFY_KEY = KEY;
    try {
      await new Nibify({ fetch }).unmet({ request: 'Book a meeting room' });
    } finally {
      delete process.env.NIBIFY_KEY;
    }
    assert.equal(seen[0]?.url.href, `${NIBIFY_MCP_URL}/`);
    assert.equal(seen[0]?.headers.get('authorization'), `Bearer ${KEY}`);
  });

  test('takes another address for staging and local', async () => {
    const { fetch, seen } = fakeFetch(succeeded({ status: 'recorded', message: 'Recorded.' }));
    const nibify = new Nibify({ key: KEY, url: 'http://127.0.0.1:3203/', fetch });
    await nibify.unmet({ request: 'Book a meeting room' });
    assert.equal(seen[0]?.url.href, 'http://127.0.0.1:3203/');
  });

  test('refuses to start without a key or a fetch, and with a key that is not an assistant key', () => {
    assert.throws(() => new Nibify(), { code: 'missing_key' });
    assert.throws(() => new Nibify({ key: 'nbc_conversation' }), { code: 'invalid_key' });
  });

  test('without a key, calls through the fetch it is given and adds no credential', async () => {
    const { fetch, seen } = fakeFetch(succeeded({ status: 'recorded', message: 'Recorded.' }));
    const nibify = new Nibify({ fetch });
    await nibify.unmet({ request: 'Book a meeting room' });
    assert.equal(seen[0]?.headers.get('authorization'), null);
    assert.equal(nibify.verifies, false);
  });
});

describe('ask, notify and unmet', () => {
  test('ask is one stateless tools/call of the 2026-07-28 revision', async () => {
    const { fetch, seen } = fakeFetch(succeeded(ASKED));
    const nibify = new Nibify({ key: KEY, fetch });

    const result = await nibify.ask({
      conversation: 'cnv_01',
      question: 'Pay the Kiwi Studio invoice?',
      fields: [{ name: 'amount', type: 'amount', label: 'Amount', currency: 'EUR' }],
    });

    assert.deepEqual(result, { nibify: 1, ...ASKED });
    const call = seen[0];
    assert.ok(call);
    assert.equal(call.method, 'POST');
    assert.equal(call.headers.get('mcp-protocol-version'), '2026-07-28');
    assert.equal(call.headers.get('mcp-method'), 'tools/call');
    assert.equal(call.headers.get('mcp-name'), 'ask');
    assert.match(call.headers.get('accept') ?? '', /text\/event-stream/);
    const params = paramsOf(call.body);
    assert.equal(params.name, 'ask');
    assert.equal(params.arguments.question, 'Pay the Kiwi Studio invoice?');
    assert.equal(params._meta['io.modelcontextprotocol/protocolVersion'], '2026-07-28');
    assert.deepEqual(params._meta['io.modelcontextprotocol/clientInfo'], {
      name: '@nibify/sdk',
      version: SDK_VERSION,
    });
  });

  test('the idempotency key and the gate travel in _meta, never in the arguments', async () => {
    const { fetch, seen } = fakeFetch(succeeded(ASKED), succeeded(ASKED));
    const nibify = new Nibify({ key: KEY, fetch });

    await nibify.ask(
      { tool: 'pay_invoice', arguments: { invoice: 'inv_1' } },
      { idempotencyKey: 'invoice-inv_1', gate: true },
    );
    await nibify.ask({ question: 'Ship it?' });

    const first = paramsOf(seen[0]?.body);
    assert.equal(first._meta['app.nibify/idempotencyKey'], 'invoice-inv_1');
    assert.equal(first._meta['app.nibify/gate'], true);
    assert.deepEqual(Object.keys(first.arguments).sort(), ['arguments', 'tool']);
    const second = paramsOf(seen[1]?.body);
    assert.match(String(second._meta['app.nibify/idempotencyKey']), /^[0-9a-f-]{36}$/);
    assert.equal('app.nibify/gate' in second._meta, false);
  });

  test('ask is retried after a dropped connection under the same idempotency key', async () => {
    const dropped: Reply = () => {
      throw new TypeError('fetch failed');
    };
    const { fetch, seen } = fakeFetch(dropped, succeeded(ASKED));
    const nibify = new Nibify({ key: KEY, fetch });

    await nibify.ask({ question: 'Ship it?' });

    assert.equal(seen.length, 2);
    assert.equal(
      paramsOf(seen[0]?.body)._meta['app.nibify/idempotencyKey'],
      paramsOf(seen[1]?.body)._meta['app.nibify/idempotencyKey'],
    );
  });

  test('ask waits out rate_limited and calls again', async () => {
    const { fetch, seen } = fakeFetch(
      toolError('rate_limited', 'retry after 0 s', { retryAfterSeconds: 0 }),
      succeeded(ASKED),
    );
    await new Nibify({ key: KEY, fetch }).ask({ question: 'Ship it?' });
    assert.equal(seen.length, 2);
  });

  test('notify is never retried', async () => {
    const { fetch, seen } = fakeFetch(json(503, {}));
    const error = await codeOf(new Nibify({ key: KEY, fetch }).notify({ text: 'Done.' }));
    assert.equal(error.status, 503);
    assert.equal(seen.length, 1);
  });

  test('notify returns how the text went out', async () => {
    const { fetch } = fakeFetch(
      succeeded({
        status: 'sent',
        as: 'reply',
        message: 'Sent as your reply in this conversation.',
      }),
    );
    const result = await new Nibify({ key: KEY, fetch }).notify({
      conversation: 'cnv_01',
      text: 'Paid.',
    });
    assert.equal(result.as, 'reply');
  });

  test('a tool error is a NibifyError with the code and the details the model would read', async () => {
    const { fetch } = fakeFetch(
      toolError('invalid_arguments', 'Correct the arguments below and call ask again.', {
        details: [{ pointer: 'fields[0].options', message: 'required' }],
      }),
    );
    const error = await codeOf(
      new Nibify({ key: KEY, fetch }).ask({
        question: 'Which?',
        fields: [{ name: 'pick', type: 'choice', label: 'Pick' }],
      }),
    );
    assert.equal(error.code, 'invalid_arguments');
    assert.equal(error.status, 200);
    assert.deepEqual(error.details, [{ pointer: 'fields[0].options', message: 'required' }]);
  });

  test('a key Nibify does not know is invalid_key, at once', async () => {
    const { fetch, seen } = fakeFetch(
      json(
        401,
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32001, message: 'Missing or invalid Nibify credential.' },
        },
        { 'www-authenticate': 'Bearer realm="nibify", error="invalid_token"' },
      ),
    );
    const error = await codeOf(new Nibify({ key: KEY, fetch }).ask({ question: 'Ship it?' }));
    assert.equal(error.code, 'invalid_key');
    assert.equal(error.status, 401);
    assert.equal(error.message, 'Missing or invalid Nibify credential.');
    assert.equal(seen.length, 1);
  });

  test('a JSON-RPC error is a protocol_error', async () => {
    const { fetch } = fakeFetch(
      json(200, {
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32602, message: 'Unknown tool "asks".' },
      }),
    );
    const error = await codeOf(new Nibify({ key: KEY, fetch }).unmet({ request: 'x' }));
    assert.equal(error.code, 'protocol_error');
  });

  test('reads an answer sent as a stream of events', async () => {
    const { fetch } = fakeFetch(
      () =>
        new Response(
          `event: message\ndata: ${JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{ type: 'text', text: 'Recorded.' }],
              structuredContent: { nibify: 1, status: 'recorded', message: 'Recorded.' },
            },
          })}\n\n`,
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    const result = await new Nibify({ key: KEY, fetch }).unmet({ request: 'x' });
    assert.equal(result.status, 'recorded');
  });
});
