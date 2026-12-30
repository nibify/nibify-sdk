# @nibify/sdk

Let your agent ask the people of a Nibify account for a decision, tell them something, and receive what they write to it.

```sh
npm install @nibify/sdk@next
```

```ts
import { Nibify } from '@nibify/sdk';

const nibify = new Nibify(); // reads NIBIFY_KEY

export const POST = nibify.handler(async (message) => {
  if (message.kind === 'decision') return; // the answer to an ask, see below

  await nibify.ask({
    conversation: message.conversation.reference,
    question: 'Pay the Kiwi Studio invoice?',
    fields: [{ name: 'amount', type: 'amount', label: 'Amount', currency: 'EUR', required: true }],
  });
  return 'I asked Giulia to confirm the amount.';
});
```

This is the 2.0 prerelease, on the `next` tag. `latest` is still 0.2.1, for the API that 2.0 replaces.

ESM, Node ≥ 20.3, Bun, Deno and Workers: anything with `fetch` and Web Crypto. No runtime dependencies. Not for the browser: the client holds the assistant's key.

## The client

```ts
new Nibify({ key?, url?, fetch? })
```

- `key`: the assistant's key, `nbm_…`, from the console. Left out, `NIBIFY_KEY`. It is the only setting: it authenticates every call, and the key Nibify signs its messages with is derived from it, so rotating it in the console rotates both.
- `url`: `https://mcp.nibify.app` unless you point it at staging or a local server.
- `fetch`: used for every call. See [The key outside the process](#the-key-outside-the-process).

No key and no `fetch` throws a `NibifyError` at once (`missing_key`); a key that does not start with `nbm_` throws `invalid_key`.

## Receiving: the handler

Nibify sends every message for your assistant as a signed `POST` to the agent's URL you set in the console. The handler verifies `Nibify-Signature`, hands each message to your function once, and answers:

- `200` with `{ "text": … }` when your function returns a string or `{ text }`: that is your reply in the conversation;
- `202` when it returns nothing: reply later with `notify`. Do that for anything that takes longer than 100 seconds, which is how long Nibify waits before it shows "hasn't answered yet".

```ts
nibify.handler(onMessage, { onError? }) // (request: Request) => Promise<Response>
nibify.nodeHandler(onMessage, { onError? }) // (req, res) => Promise<void>, for node:http and Express
```

The message is a `NibifyMessage`: who speaks (`person`, with name, email, role and Groups), the account, the assistant, `conversation.reference`, the `text`, a Command's `fields`, the `files`, and in a decision the `decision`. Its `kind` is `message`, `command` or `decision`.

- **A bad signature** answers `401` and never reaches your function. The signature holds for 300 seconds either way.
- **A retry of the same `Nibify-Message-Id`** gets the first delivery's answer, and your function runs once. This holds within one process: a deployment with several instances deduplicates on `message.id` itself.
- **A throw** answers `500` and goes to `onError` (`console.error` by default); Nibify's retry then runs your function again.
- **With Express**, mount the handler before `express.json()`, or give it `express.raw({ type: 'application/json' })`: the signature covers the exact bytes.

`nibify.verify(body, signature)` does the check alone and returns the message, for a framework the two handlers do not fit.

## Asking: ask, notify, unmet

The three tools of the Nibify MCP, as typed functions. The argument types are generated from the contract, so your editor shows the same descriptions a model reads.

```ts
nibify.ask(args, { idempotencyKey?, gate?, signal? }): Promise<AskResult>
nibify.notify(args, { signal? }): Promise<NotifyResult>
nibify.unmet(args, { signal? }): Promise<UnmetResult>
```

- **`ask`** opens a card and returns at once: `{ nibify: 1, ask: 'crd_…', status: 'sent', message }`. The decision comes later, as a new `NibifyMessage` of kind `decision` whose `decision.ask` is that id, or through [`waitForDecision`](#the-ask-that-waits). `status` is `waiting_for_setup` for a tool nobody has set a rule for yet, and `approved` when the console says nobody confirms that tool: then no decision follows.
- **`notify`** with `conversation` and without `to` is your reply in that conversation; with `to` it is a card per person. `as` says which.
- **`unmet`** records a request your agent cannot fulfil, for the people who build it.

Two options never reach a model, and travel in the call's `_meta`:

- `idempotencyKey`: the same key within 24 hours returns the same card. Left out, each call gets a fresh one, kept across its own retries.
- `gate`: with `tool`, this `ask` is your code's own gate before it runs the tool, and Nibify records the Confirmation as coming from the Platform. HTTP assistants only.

## Files

A file travels by reference: Nibify shows it with the card or the reply, and keeps its own copy.

```ts
const report = await nibify.uploadFile(bytes, { name: 'Report Q4.pdf', mediaType: 'application/pdf' });
await nibify.notify({ text: 'The Q4 report.', to: ['finance'], files: [report] });
```

`uploadFile(data, { name, mediaType?, signal? })` sends the bytes to `POST https://mcp.nibify.app/files` and resolves with `{ nibify: 1, file: 'fil_…', name, mediaType, size, expiresAt }`. `data` is a `Blob`, an `ArrayBuffer` or a typed array. Nibify reads the type from the bytes: up to 20 MB, an image, a PDF, text (txt, md, csv, json) or an Office document (docx, xlsx, pptx); anything else is refused with `file_rejected`. A file no `ask` or `notify` uses within a day is deleted.

`files` in `ask` and `notify` takes up to ten, each one of:

- what `uploadFile` returned, or its id, `'fil_…'`; also the id of a file in a message from Nibify;
- `{ data, name, mediaType? }`: bytes the client uploads first, then passes by id;
- `{ url }`: an `https` address Nibify downloads the file from, once, before answering;
- `{ path }`: a file in the agent's own session, on Claude Managed Agents or in OpenAI's hosted environment;
- `{ file }`, `{ url }` or `{ path }` with a `name`, the one people see.

A file Nibify cannot read fails the call with `file_unreadable`; one outside the rules with `file_rejected`.

## The ask that waits

For a script Nibify cannot reach, with no URL to receive the decision on:

```ts
const { ask } = await nibify.ask({ question: 'Ship v2.4.1 to production?' });
const state = await nibify.waitForDecision(ask, { timeout?, signal? });

if (state.status === 'closed' && state.decision.outcome === 'approved') ship();
```

It calls `GET https://mcp.nibify.app/asks/{crd_…}?wait=30` again and again until the card closes, and resolves with `{ status: 'closed', decision }`, the decision in the form of the `NibifyMessage`. `outcome` is `approved`, `declined`, `answered`, `withdrawn` or `expired`, and `fields` holds what the person filled in.

- `timeout` (milliseconds) resolves with `{ status: 'open' }`: the card is still open, and you can wait again. Left out, it waits as long as the card stays open.
- An aborted `signal` rejects with its reason.
- A dropped connection, a `5xx` and a `429` are waited out, the last for as long as `Retry-After` says. An ask that is not this assistant's rejects with `not_found`.

## The key outside the process

Without a key, the client still calls Nibify if you give it a `fetch` that adds the credential, for example one that sends every call through a proxy that injects `Authorization: Bearer nbm_…`:

```ts
const nibify = new Nibify({
  fetch: (url, init) => fetch(String(url).replace('https://mcp.nibify.app', 'http://vault-proxy:8080'), init),
});
```

Such a client only calls. It cannot verify what Nibify sends, because the signing key is derived from the assistant's key: `handler`, `nodeHandler` and `verify` throw `missing_key`, and `nibify.verifies` is `false`.

## Errors and retries

Every failure is a `NibifyError` with `status` (the HTTP status, `200` for a tool error, `null` when no answer came back: `network_error`), Nibify's `code`, `details` (one `pointer` and `message` per problem, like `fields[1].options`) and `retryAfterSeconds`.

- A tool error carries the tool's code: `invalid_arguments`, `unknown_recipient`, `unknown_conversation`, `unknown_view`, `view_data_mismatch`, `file_unreadable`, `file_rejected`, `plan_limit_reached`, `rate_limited`, and the others of the contract.
- A key Nibify refuses is `invalid_key`, with `status: 401`.
- `ask`, `unmet` and `uploadFile` are retried after a network failure, a `5xx` or `rate_limited`, up to three times: `ask` under one idempotency key, so there is always one card. `notify` is never retried, because a retry could tell people twice.

The contracts are in [`contracts/`](https://github.com/nibify/nibify-sdk/tree/main/contracts). Code: <https://github.com/nibify/nibify-sdk> · MIT License.
