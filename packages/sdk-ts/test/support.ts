/** An assistant's key, a `NibifyMessage`, and the backend's signing, byte for byte. */
import { createHmac } from 'node:crypto';

import type { NibifyMessage } from '../src/index.ts';

export const KEY = 'nbm_' + 'k3y'.repeat(14);
export const OTHER_KEY = 'nbm_' + 'r0t'.repeat(14);

export const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/** `signMessage` of the backend's `platforms/http/signature.ts`. */
export function sign(body: string, key = KEY, t = nowSeconds()): string {
  const signingKey = createHmac('sha256', key).update('nibify-signing-v1').digest();
  return `t=${t},v1=${createHmac('sha256', signingKey).update(`${t}.${body}`).digest('hex')}`;
}

export function message(overrides: Partial<NibifyMessage> = {}): NibifyMessage {
  return {
    nibify: 1,
    id: 'msg_01JF3Q8M2Z7K',
    kind: 'message',
    sentAt: '2026-12-28T10:00:00.000Z',
    test: false,
    account: { id: 'acc_01', name: 'Arcadia' },
    assistant: { id: 'ast_01', name: 'Invoices' },
    conversation: { reference: 'cnv_01JF3Q8M2Z7K' },
    person: {
      id: 'per_01',
      name: 'Giulia Rossi',
      email: 'giulia@arcadia.it',
      role: 'member',
      groups: ['finance'],
    },
    text: 'Pay the Kiwi Studio invoice',
    files: [],
    ...overrides,
  };
}

export function decision(): NonNullable<NibifyMessage['decision']> {
  return {
    ask: 'crd_01',
    question: 'Pay the Kiwi Studio invoice?',
    tool: null,
    arguments: null,
    outcome: 'approved',
    fields: { amount: { amount: '1240.00', currency: 'EUR' } },
    answeredBy: message().person,
    signed: false,
    note: null,
    answeredAt: '2026-12-28T10:05:00.000Z',
  };
}
