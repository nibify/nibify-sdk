/**
 * Runs the handler where no Node builtin resolves and `process` does not exist: Web Crypto,
 * `Request`, `Response` and the language, as on Workers or Deno. Prints one JSON line.
 */
import { register } from 'node:module';

const REFUSE_BUILTINS = `
  import { isBuiltin } from 'node:module';
  export async function resolve(specifier, context, nextResolve) {
    if (isBuiltin(specifier)) throw new Error('a Node builtin was imported: ' + specifier);
    return nextResolve(specifier, context);
  }
`;

register(`data:text/javascript,${encodeURIComponent(REFUSE_BUILTINS)}`);

// `Buffer` stays: Node's own `Request` and `Response` need it. The test reads src/ for it instead.
delete (globalThis as { process?: unknown }).process;

const { Nibify } = await import('../../src/index.ts');

const KEY = 'nbm_' + 'ab'.repeat(21);
const encoder = new TextEncoder();

async function hmac(key: Uint8Array, data: string): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey(
    'raw',
    key as Uint8Array<ArrayBuffer>,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, encoder.encode(data)));
}

async function sign(body: string, t: number): Promise<string> {
  const signingKey = await hmac(encoder.encode(KEY), 'nibify-signing-v1');
  const digest = await hmac(signingKey, `${t}.${body}`);
  return `t=${t},v1=${Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

const handle = new Nibify({ key: KEY }).handler(() => 'ok');

async function status(body: string, signature: string): Promise<number> {
  const response = await handle(
    new Request('https://agent.example/', {
      method: 'POST',
      headers: { 'nibify-signature': signature },
      body,
    }),
  );
  return response.status;
}

const now = Math.floor(Date.now() / 1000);
const body = JSON.stringify({
  nibify: 1,
  id: 'msg_1',
  kind: 'message',
  conversation: { reference: 'cnv_1' },
});

console.log(
  JSON.stringify({
    process: typeof globalThis.process,
    valid: await status(body, await sign(body, now)),
    altered: await status(body.replace('msg_1', 'msg_2'), await sign(body, now)),
    expired: await status(body, await sign(body, now - 301)),
  }),
);
