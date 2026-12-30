import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { MAX_FILE_BYTES, Nibify, NibifyError } from '../src/index.ts';
import { fakeFetch, json, type Reply } from './fake-fetch.ts';
import { KEY } from './support.ts';

const UPLOADED = {
  nibify: 1,
  file: 'fil_01JRUPLOADED',
  name: 'Fattura «2041».pdf',
  mediaType: 'application/pdf',
  size: 9,
  expiresAt: '2026-12-31T10:00:00.000Z',
};

const PDF = new TextEncoder().encode('%PDF-1.7\n');

const notified: Reply = (seen) =>
  json(200, {
    jsonrpc: '2.0',
    id: (seen.body as { id: number }).id,
    result: {
      content: [{ type: 'text', text: 'Sent as a card.' }],
      structuredContent: { nibify: 1, status: 'sent', as: 'card', message: 'Sent as a card.' },
    },
  })(seen);

const argumentsOf = (body: unknown) =>
  (body as { params: { arguments: Record<string, unknown> } }).params.arguments;

async function refusal(promise: Promise<unknown>): Promise<NibifyError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof NibifyError, String(error));
    return error;
  }
  assert.fail('resolved');
}

describe('uploadFile', () => {
  test('posts the bytes to /files with the name percent-encoded, and returns the id', async () => {
    const { fetch, seen } = fakeFetch(json(201, UPLOADED));
    const nibify = new Nibify({ key: KEY, fetch });

    const uploaded = await nibify.uploadFile(PDF, {
      name: 'Fattura «2041».pdf',
      mediaType: 'application/pdf',
    });

    assert.deepEqual(uploaded, UPLOADED);
    const call = seen[0];
    assert.ok(call);
    assert.equal(call.method, 'POST');
    assert.equal(call.url.href, 'https://mcp.nibify.app/files');
    assert.equal(call.headers.get('authorization'), `Bearer ${KEY}`);
    assert.equal(call.headers.get('content-type'), 'application/pdf');
    assert.equal(call.headers.get('nibify-file-name'), 'Fattura%20%C2%AB2041%C2%BB.pdf');
    assert.deepEqual(call.body, PDF);
  });

  test("takes a Blob with the Blob's type, and a Buffer", async () => {
    const { fetch, seen } = fakeFetch(json(201, UPLOADED), json(201, UPLOADED));
    const nibify = new Nibify({ key: KEY, fetch });

    await nibify.uploadFile(new Blob([PDF], { type: 'application/pdf' }), { name: 'a.pdf' });
    await nibify.uploadFile(Buffer.from(PDF), { name: 'b.pdf' });

    assert.equal(seen[0]?.headers.get('content-type'), 'application/pdf');
    assert.equal(seen[1]?.headers.get('content-type'), 'application/octet-stream');
    assert.deepEqual(seen[1]?.body, PDF);
  });

  test('refuses a file over 20 MB before sending it', async () => {
    const { fetch, seen } = fakeFetch();
    const nibify = new Nibify({ key: KEY, fetch });

    const error = await refusal(
      nibify.uploadFile(new Uint8Array(MAX_FILE_BYTES + 1), { name: 'huge.csv' }),
    );

    assert.equal(error.code, 'file_rejected');
    assert.equal(seen.length, 0);
  });

  test("hands on Nibify's refusal, and retries a 5xx", async () => {
    const { fetch, seen } = fakeFetch(
      json(503, { error: { code: 'internal_error', message: 'Try again.' } }),
      json(415, { error: { code: 'file_rejected', message: 'The file is not an image.' } }),
    );
    const nibify = new Nibify({ key: KEY, fetch });

    const error = await refusal(nibify.uploadFile(PDF, { name: 'program' }));

    assert.equal(seen.length, 2);
    assert.equal(error.code, 'file_rejected');
    assert.equal(error.status, 415);
  });
});

describe('files in ask and notify', () => {
  test('passes references through, and turns ids and uploads into `file`', async () => {
    const { fetch, seen } = fakeFetch(notified);
    const nibify = new Nibify({ key: KEY, fetch });

    await nibify.notify({
      text: 'The December report.',
      to: ['finance'],
      files: [
        'fil_01JRID',
        UPLOADED,
        { url: 'https://files.example/report.pdf', name: 'Report.pdf' },
        { path: '/mnt/session/outputs/agenda.pdf' },
      ],
    });

    assert.deepEqual(argumentsOf(seen[0]?.body).files, [
      { file: 'fil_01JRID' },
      { file: 'fil_01JRUPLOADED' },
      { url: 'https://files.example/report.pdf', name: 'Report.pdf' },
      { path: '/mnt/session/outputs/agenda.pdf' },
    ]);
  });

  test('uploads bytes given inline first, once, then asks', async () => {
    const asked: Reply = (seen) =>
      json(200, {
        jsonrpc: '2.0',
        id: (seen.body as { id: number }).id,
        result: {
          content: [{ type: 'text', text: 'Asked.' }],
          structuredContent: { nibify: 1, ask: 'crd_01', status: 'sent', message: 'Asked.' },
        },
      })(seen);
    const { fetch, seen } = fakeFetch(json(201, UPLOADED), asked);
    const nibify = new Nibify({ key: KEY, fetch });

    await nibify.ask({
      question: 'Approve this invoice?',
      files: [{ data: PDF, name: 'invoice.pdf', mediaType: 'application/pdf' }],
    });

    assert.equal(seen[0]?.url.pathname, '/files');
    assert.equal(seen[0]?.headers.get('nibify-file-name'), 'invoice.pdf');
    assert.deepEqual(argumentsOf(seen[1]?.body).files, [{ file: 'fil_01JRUPLOADED' }]);
  });

  test('leaves `files` out when none are given', async () => {
    const { fetch, seen } = fakeFetch(notified);
    await new Nibify({ key: KEY, fetch }).notify({ text: 'Done.', to: ['owner'] });
    assert.equal('files' in argumentsOf(seen[0]?.body), false);
  });
});
