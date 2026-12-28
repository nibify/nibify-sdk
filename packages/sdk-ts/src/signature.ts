/**
 * `Nibify-Signature: t=<epoch>,v1=<hex>` over `${t}.${body}`, keyed with
 * `HMAC-SHA256(assistant key, "nibify-signing-v1")`, checked with Web Crypto. ADR-0050 §4.
 */
import { NibifyError } from './errors.ts';

export const SIGNATURE_TOLERANCE_SECONDS = 300;

const SIGNING_LABEL = 'nibify-signing-v1';

const encoder = new TextEncoder();

async function hmac(key: Uint8Array, data: string): Promise<Uint8Array> {
  const imported = await globalThis.crypto.subtle.importKey(
    'raw',
    key as Uint8Array<ArrayBuffer>,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(
    await globalThis.crypto.subtle.sign('HMAC', imported, encoder.encode(data)),
  );
}

/** The key's UTF-8 bytes, `nbm_` included, are the HMAC key. */
export function signingKey(assistantKey: string): Promise<Uint8Array> {
  return hmac(encoder.encode(assistantKey), SIGNING_LABEL);
}

export interface VerifyInput {
  /** The request body exactly as received, before any `JSON.parse`. */
  body: string;
  signature: string | null | undefined;
  signingKey: Uint8Array;
  now?: Date;
}

/** Resolves when a `v1` digest holds within the tolerance; rejects with a `NibifyError` naming why not. */
export async function verifySignature(input: VerifyInput): Promise<void> {
  const { body, signature, now = new Date() } = input;
  if (typeof body !== 'string') {
    throw failure(
      'signature_body_not_raw',
      'Pass the raw request body as a string: a parsed and re-serialised body is not the bytes that were signed.',
    );
  }
  if (!signature) throw failure('signature_missing', 'The Nibify-Signature header is missing.');

  const { timestamp, digests } = parse(signature);
  if (timestamp === undefined || digests.length === 0) {
    throw failure(
      'signature_malformed',
      'The Nibify-Signature header has no t=<epoch> or no v1=<hex>.',
    );
  }

  // Digest before `t`: an expiry then names a genuine message, and a forged `t` is a mismatch.
  const expected = await hmac(input.signingKey, `${timestamp}.${body}`);
  if (!digests.some((digest) => equalInConstantTime(expected, digest))) {
    throw failure(
      'signature_mismatch',
      "No v1 signature matches: either the body is not the bytes that were sent, or the key is not this assistant's current one.",
    );
  }

  const age = Math.floor(now.getTime() / 1000) - timestamp;
  if (Math.abs(age) > SIGNATURE_TOLERANCE_SECONDS) {
    throw failure(
      'signature_expired',
      `The signature is genuine but its t is ${Math.abs(age)} s ${age >= 0 ? 'old' : 'in the future'}, over the ${SIGNATURE_TOLERANCE_SECONDS} s tolerance: a replay, or a clock that is off.`,
    );
  }
}

function parse(header: string): { timestamp: number | undefined; digests: Uint8Array[] } {
  let timestamp: number | undefined;
  const digests: Uint8Array[] = [];
  for (const part of header.split(',')) {
    const equals = part.indexOf('=');
    if (equals === -1) continue;
    const key = part.slice(0, equals).trim();
    const value = part.slice(equals + 1).trim();
    if (key === 't' && /^\d+$/.test(value)) timestamp = Number(value);
    if (key === 'v1' && /^[0-9a-f]{64}$/i.test(value)) digests.push(fromHex(value));
  }
  return { timestamp, digests };
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function equalInConstantTime(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return difference === 0;
}

function failure(code: string, message: string): NibifyError {
  return new NibifyError({ status: null, code, message });
}
