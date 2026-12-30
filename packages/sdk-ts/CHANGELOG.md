# Changelog

## 2.0.0-next.1

**Files.**

- `uploadFile(data, { name, mediaType? })` uploads a file to `POST https://mcp.nibify.app/files` and returns `{ nibify: 1, file: 'fil_…', name, mediaType, size, expiresAt }`. A file over 20 MB is refused before it is sent.
- `files` in `ask` and `notify` also takes an id, what `uploadFile` returned, and `{ data, name, mediaType? }`, which the client uploads first. References in the form of the contract, `{ file }`, `{ url }` and `{ path }`, pass through as they are.

## 2.0.0-next.0

**A new SDK for Nibify 2.0, on the `next` tag.** The 0.x API (`ask()` with surfaces, Requests, threads, `webhooks.verify()`, the component constructors) is gone, and so is `NIBIFY_API_KEY`.

- One setting, the assistant's key: `NIBIFY_KEY=nbm_…`. The address, `https://mcp.nibify.app`, is a constant you override only for staging and local.
- The SDK is a client of the Nibify MCP. `ask`, `notify` and `unmet` are typed functions whose argument types are generated from `contracts/nibify-mcp-v1.json`; `NibifyMessage` is generated from `contracts/nibify-message-v1.json`.
- `ask` returns at once with the card's id. `idempotencyKey` and `gate` are options that travel in `_meta`, never in the arguments.
- `waitForDecision(ask)` waits for the decision with `GET /asks/{id}?wait=30`, for a script Nibify cannot reach.
- `handler()` and `nodeHandler()` receive the messages Nibify sends an HTTP agent: they verify `Nibify-Signature` with the key derived from the assistant's, run your function once per `Nibify-Message-Id`, and answer `200` with `{ text }` or `202`. `verify()` does the check alone.
- Without a key, a client given a `fetch` that adds the credential still calls Nibify, and cannot receive.

## 0.2.1

The README describes the current form only. No change to the code.

## 0.2.0

**Breaking: surfaces are written for the Nibify catalog v2, which is A2UI 1.0.** Before, `{ path: '/note' }`, `variant: 'h4'` and `validationRegexp: '^.+$'`; now `{ '@path': '/note' }`, `text: '#### Title'` and `'@checks': [{ condition: { '@call': 'regex', args: { value: { '@path': '/note' }, pattern: '^.+$' } }, message: '…' }]`. A server on catalog v2 refuses a surface in the old form with `422 surface_invalid`.

- The component constructors are generated from `@nibify/catalog@2`.
- A binding is `{ '@path': … }`. Props take `StringOrPath`, `NumberOrPath`, `BooleanOrPath` or `StringListOrPath`: a literal or a binding, never a function call. An action's `context` takes `ContextValue`. `DynamicValue` and `DynamicStringList` are gone; `DynamicString`, `DynamicNumber` and `DynamicBoolean` are now A2UI's own and also admit a function call, which only `@checks` takes.
- `Text.variant` is `caption` or `body`. A heading is Markdown, `#` to `#####`.
- `TextField` takes `@checks`, a list of `CheckRule` whose `condition` calls `required` or `regex` (`RequiredFunction`, `RegexFunction`); `validationRegexp` is gone, and `value` is required.
- The envelope's keys carry `@`: `@accessibility` (was `accessibility`), `@catalogId`, `@metadata`.
- An action is an `event` and nothing else.

## 0.1.0

The first release: `ask()`, `notify()`, the Request handle, the lists, `webhooks.verify()` and the component constructors of the catalog v1, A2UI 0.9.1.
