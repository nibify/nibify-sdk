/**
 * `waitForDecision` against a local stub of `mcp.nibify.app`: `POST /` answers `ask`,
 * `GET /asks/{id}?wait=` holds and answers in the shape of the 2.0 plan.
 */
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';

import { Nibify, NibifyError, type Decision } from '../src/index.ts';
import { KEY, decision } from './support.ts';

type Route = (req: IncomingMessage, res: ServerResponse, url: URL) => void | Promise<void>;

interface Poll {
  ask: string;
  wait: string | null;
  authorization: string | undefined;
}

describe('waitForDecision', () => {
  let server: Server;
  let base: string;
  let polls: Poll[];
  let route: Route;

  const send = (res: ServerResponse, status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const open = (ask: string) => ({ nibify: 1, ask, status: 'open' });
  const closed = (ask: string, value: Decision = decision()) => ({
    nibify: 1,
    ask,
    status: 'closed',
    decision: { ...value, ask },
  });

  before(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://stub');
      const ask = /^\/asks\/([^/]+)$/.exec(url.pathname)?.[1];
      if (req.method === 'GET' && ask) {
        polls.push({
          ask: decodeURIComponent(ask),
          wait: url.searchParams.get('wait'),
          authorization: req.headers.authorization,
        });
      }
      void route(req, res, url);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    polls = [];
  });

  after(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const client = () => new Nibify({ key: KEY, url: base });

  test('asks, then polls with the same key until the card closes', async () => {
    let answered = 0;
    route = async (req, res, url) => {
      if (req.method === 'POST' && url.pathname === '/') {
        let raw = '';
        for await (const chunk of req) raw += String(chunk);
        const { id } = JSON.parse(raw) as { id: number };
        return send(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: 'Asked.' }],
            structuredContent: { nibify: 1, ask: 'crd_01', status: 'sent', message: 'Asked.' },
          },
        });
      }
      answered++;
      send(res, 200, answered < 3 ? open('crd_01') : closed('crd_01'));
    };

    const nibify = client();
    const { ask } = await nibify.ask({ question: 'Pay the Kiwi Studio invoice?' });
    const state = await nibify.waitForDecision(ask);

    assert.equal(state.status, 'closed');
    if (state.status !== 'closed') return;
    assert.equal(state.decision.outcome, 'approved');
    assert.deepEqual(state.decision.fields.amount, { amount: '1240.00', currency: 'EUR' });
    assert.equal(polls.length, 3);
    for (const poll of polls) {
      assert.equal(poll.ask, 'crd_01');
      assert.equal(poll.wait, '30');
      assert.equal(poll.authorization, `Bearer ${KEY}`);
    }
  });

  test('asks the server to hold no longer than the time left', async () => {
    route = (_req, res) => send(res, 200, open('crd_02'));
    const state = await client().waitForDecision('crd_02', { timeout: 1500 });
    assert.deepEqual(state, open('crd_02'));
    assert.equal(polls[0]?.wait, '2');
  });

  test('a timeout while the server holds resolves with open, not an error', async () => {
    route = () => undefined;
    const started = Date.now();
    const state = await client().waitForDecision('crd_03', { timeout: 300 });
    assert.equal(state.status, 'open');
    assert.ok(Date.now() - started < 2000);
  });

  test('a 5xx or a dropped poll is waited out', async () => {
    let calls = 0;
    route = (req, res) => {
      calls++;
      if (calls === 1) return send(res, 503, { error: { code: 'unavailable', message: 'x' } });
      if (calls === 2) return void req.socket.destroy();
      send(res, 200, closed('crd_04'));
    };
    const state = await client().waitForDecision('crd_04');
    assert.equal(state.status, 'closed');
    assert.equal(calls, 3);
  });

  test('a 429 is waited out for as long as Retry-After says', async () => {
    let calls = 0;
    route = (_req, res) => {
      calls++;
      if (calls === 1) {
        res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '1' });
        res.end(
          JSON.stringify({
            error: { code: 'rate_limited', message: 'retry after 1 s', retryAfterSeconds: 1 },
          }),
        );
        return;
      }
      send(res, 200, closed('crd_08'));
    };
    const started = Date.now();
    const state = await client().waitForDecision('crd_08');
    assert.equal(state.status, 'closed');
    assert.ok(Date.now() - started >= 1000, 'answered before Retry-After');
  });

  test('a refused key is invalid_key, at once', async () => {
    route = (_req, res) => {
      res.setHeader('www-authenticate', 'Bearer realm="nibify", error="invalid_token"');
      send(res, 401, {
        error: { code: 'unauthorized', message: 'Missing or invalid Nibify credential.' },
      });
    };
    await assert.rejects(client().waitForDecision('crd_09'), { code: 'invalid_key', status: 401 });
    assert.equal(polls.length, 1);
  });

  test("an ask that is not this assistant's is an error, at once", async () => {
    route = (_req, res) =>
      send(res, 404, {
        error: { code: 'not_found', message: 'This assistant has no ask "crd_05".' },
      });
    await assert.rejects(client().waitForDecision('crd_05'), (error: unknown) => {
      assert.ok(error instanceof NibifyError);
      assert.equal(error.status, 404);
      assert.equal(error.code, 'not_found');
      return true;
    });
    assert.equal(polls.length, 1);
  });

  test('an aborted signal rejects with its reason', async () => {
    route = () => undefined;
    const controller = new AbortController();
    const reason = new Error('shutting down');
    setTimeout(() => controller.abort(reason), 50);
    await assert.rejects(
      client().waitForDecision('crd_06', { signal: controller.signal }),
      (error) => error === reason,
    );
  });

  test('a closed answer for another ask is a protocol_error', async () => {
    route = (_req, res) => send(res, 200, closed('crd_other'));
    await assert.rejects(client().waitForDecision('crd_07'), { code: 'protocol_error' });
  });
});
