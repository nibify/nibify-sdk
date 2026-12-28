/** `NibifyError`: what Nibify refused, a call that never reached it, or a message that did not verify. */

export interface ErrorDetail {
  /** Where in what you sent, like `fields[1].options`. */
  pointer: string;
  message: string;
}

export interface NibifyErrorInit {
  status: number | null;
  code: string;
  message: string;
  details?: ErrorDetail[];
  retryAfterSeconds?: number;
  cause?: unknown;
}

/**
 * `status` is the HTTP status of Nibify's answer, `200` for a tool error, and `null` when no
 * answer came back. `code` is Nibify's own whenever it sent one, like `unknown_recipient`.
 */
export class NibifyError extends Error {
  override readonly name = 'NibifyError';
  readonly status: number | null;
  readonly code: string;
  readonly details: ErrorDetail[];
  readonly retryAfterSeconds: number | undefined;

  constructor(init: NibifyErrorInit) {
    super(init.message, { cause: init.cause });
    this.status = init.status;
    this.code = init.code;
    this.details = init.details ?? [];
    this.retryAfterSeconds = init.retryAfterSeconds;
  }
}
