# Nibify Catalog

The components an agent may use in a Nibify surface, as an A2UI 1.0 catalog.

```
https://nibify.app/catalogs/nibify/v2/catalog.json
```

That URL is the catalog's identity and its documentation. It is **not** a runtime dependency: the catalog is compiled into the server and into the app, so an unreachable nibify.app has no effect on delivering or rendering a message.

The set is a restricted subset of the [A2UI Basic catalog](https://github.com/a2ui-project/a2ui/blob/main/catalogs/basic/v1/catalog.json): the names and the semantics are A2UI's, the selection is ours. Three components are our own, under [Our own additions](#our-own-additions). The wire format is A2UI itself rather than a shape of our own, so a surface reaches the official Flutter renderer with no translation layer in between — ADR-0001. How the set is versioned is under [Versioning](#versioning) below, and why it is derived rather than declared is ADR-0002 and ADR-0007.

## The set

Seventeen components:

| | |
|---|---|
| Display | `Text` `Image` `Icon` `Divider` `Table` |
| Layout | `Row` `Column` `List` |
| Container | `Card` |
| Input | `Button` `TextField` `CheckBox` `ChoicePicker` `Slider` `DateTimeInput` `AmountField` `FileField` |

`Form` is not among them, and never will be: a form is a pattern — a `Column` or `Card` of inputs bound to the data model, plus a `Button` whose `action.event.context` collects their paths.

A heading is Markdown: `Text.variant` is `caption` or `body`, and a title is a `Text` whose `text` opens with `#` to `#####`.

The catalog carries no `theme`, so a surface can carry no branding: the look is the app's design system, identical for every agent. A2UI 1.0 removed the concept, and a `createSurface` with a `theme` fails validation.

The 1.0 Basic catalog also has `TextField.placeholder` and `Slider.steps`. The catalog does not take them yet: each is a prop the app has to draw, and adding one later is additive — a `propsSince`, not a new major.

### Our own additions

`AmountField`, `FileField` and `Table` are not in the Basic catalog. They came with catalog version 3, for the Fields and the Views of Nibify 2.0.

- **`AmountField`** is an amount of money. Its value is an object of two strings, `{ "amount": "86.40", "currency": "EUR" }`: the amount is a decimal with `.`, so it survives JSON without rounding, and the currency is an ISO 4217 code. `currency` on the component fixes it; without it the person picks. A check reads the amount, at `/amount` under the bound path.
- **`FileField`** asks the person for files. Its value is a binding, never a literal list, to a list of strings: the Nibify file ids, such as `fil_01JF3Q8M2Z7K00000000000001`, of the files the person attached. The app uploads the bytes and writes the ids; the catalog says nothing about how. `multiple` says whether more than one file may be attached, and `required` in its `@checks` asks for at least one.
- **`Table`** draws a list of objects in the data model, one row each. `rows` is a binding, never a literal list, and each column names the key of a row it reads, its heading, and its type: `text`, `number`, `amount`, `date` or `yes_no`, which is how a cell is drawn.

### Three functions, for `@checks` on the inputs a person fills in

The catalog defines `required`, `regex` and `numeric`, as the Basic catalog does, and nothing else: they are what a field needs to be checked in the app before it is sent (ADR-0046). `numeric` came with catalog version 3 and takes a `min`, a `max` or both. An empty value passes it: whether a field must be filled in is `required`'s to say, so an optional field with a maximum is still optional. `TextField`, `AmountField`, `FileField`, `ChoicePicker` and `DateTimeInput` take `@checks`, the last two since catalog version 3. `CheckBox` and `Slider` still do not, although the Basic catalog allows them there. There is no `formatString`, so text cannot be concatenated or formatted at render time.

The schema holds a function to that place. Where A2UI's shared types take a literal, a binding or a function call — `DynamicString` and its siblings, an action's `context`, the `@accessibility` of the envelope — this catalog takes a literal or a binding only, through its own `$defs` (`StringOrPath`, `NumberOrPath`, `BooleanOrPath`, `StringListOrPath`, `ContextValue`, `Accessibility`). Its `Action` is an `event` and nothing else, so a `Button` cannot run a local `functionCall`. A function call anywhere outside `@checks` is invalid.

`@accessibility` belongs to the envelope, not to a component, so the catalog narrows it in `anyComponent`, which applies to every component, rather than redeclaring an `@` key on each.

### A component id is an identifier

An `id` is a UAX #31 identifier — letters, digits and `_`, not starting with a digit — because A2UI 1.0 says so and the renderer refuses the whole surface over a single `reject-label`. `anyComponent` holds `id` to the pattern A2UI writes for identifiers in `common_types.json`, `^[\p{XID_Start}_][\p{XID_Continue}]*$`, so `reject_label` and `año` pass and `reject-label` and `1st` do not. The other identifiers the renderer checks were already held by the schema: the component type is one of seventeen names, the functions are the catalog's three with their own arguments, and the keys of `@metadata.extensions` follow A2UI's own pattern. A reference to a child is not checked against the pattern, as the renderer does not check it either; a reference to an id that cannot exist points at nothing.

Inside `@checks` the protocol's `@index`, the iteration index of a list template, stays valid as well: A2UI gives it to every catalog, and taking it away would mean naming a protocol function the catalog does not own.

### Written from A2UI 0.9

An agent that learned A2UI 0.9 writes a surface this catalog refuses. In 1.0:

- a binding is `{ "@path": "/note" }`, not `{ "path": "/note" }`; a function call is `{ "@call": … }`, and `accessibility` is `@accessibility`;
- a heading is Markdown in `text`, not `variant: "h4"`;
- a field is checked with `@checks`, not `validationRegexp`, and `TextField.value` is required;
- every message carries `"version": "1.0"`, and the MIME type is `application/a2ui+json`.

### `Button.variant` keeps `default`

`Button.variant` admits `default` beside `primary` and `borderless`, as the 1.0 Basic catalog does. It is worth keeping although it is redundant — omitting `variant` draws the same button — and an agent that spells out what it means and an agent that leaves the property off are writing the same surface. A catalog that accepts only one of the two is a trap in the shape of a default.

### The Dart catalog is the second copy, and it is checked rather than hoped

The renderer never reads this file. It builds its catalog in Dart, from one item per component, so every component is written down twice — here, where agents read it, and there, where the app decides what it draws and what it validates. A drift between the two fails silently on the server and visibly only to the person holding the phone: the server derives a `minCatalogVersion` from this file and tells a device it can render a message whose component that device types differently, or does not have.

The answer is a **conformance test in the app**, not generated Dart. For each component it compares the Dart schema against this file on the three things an agent can get wrong — which properties exist, which are required, and which values an enumerated property admits — and fails on a difference. Descriptions are not compared: they are prose written for a model, and are meant to differ. Generating the Dart would make drift impossible rather than merely visible, and remains the better answer if the catalog grows well past seventeen components.

## A2UI version

The catalog targets **A2UI v1.0**, which A2UI calls current and the official Flutter renderer serves. It says so in `"protocolVersion": "1.0"`, which a 1.0 catalog has to write out: omitted, it defaults to `0.9`. See ADR-0046.

## Versioning

`catalogVersion` is a monotonic integer, additive within a major and continuous across majors. Every component carries the version it was introduced in, so both the catalog's own version and a surface's `minCatalogVersion` are **derived, never declared**:

```json
"metadata": { "extensions": { "app_nibify": { "since": 2 } } }
```

The v2 set says `since: 2`, the version the catalog starts at, and `AmountField`, `FileField` and `Table` say `since: 3`. A device that registers a lower `catalogVersion` and receives a surface is an old app, and degrades the way ADR-0002 describes. `metadata.extensions` is the slot the 1.0 meta-schema leaves to catalog authors on a component definition; A2UI asks a third-party key to carry its owner's prefix, and `app_nibify` is nibify.app reversed.

Two optional siblings cover additions inside an existing component — `propsSince` for a prop added later, `enumSince` for an enum value added later. `ChoicePicker` and `DateTimeInput` carry `propsSince: { "@checks": 3 }`, so a surface needs version 3 only when it checks one of them.

A function has no such slot: the meta-schema closes a function definition to anything but its own keys. Its version lives on the catalog instead, in the catalog-level `metadata.extensions` the meta-schema does leave open, and a surface needs it only where it calls the function:

```json
"metadata": { "extensions": { "app_nibify": { "functionsSince": { "required": 2, "regex": 2, "numeric": 3 } } } }
```

[`src/min-catalog-version.mjs`](src/min-catalog-version.mjs) is the reference implementation of that derivation, and the tests are its specification. [`src/validator.mjs`](src/validator.mjs) is the same kind of thing for validation.

## Using it

The catalog is not a schema you validate against directly. It plugs into the generic A2UI wire schema, which references it as `<spec base>/catalog.json` — registering it under that URI *is* the custom-catalog mechanism. That wiring has exactly one correct form and several plausible wrong ones, so it ships here rather than being rebuilt by each consumer:

```js
import { createValidator, validateSurface } from '@nibify/catalog/validator';

const validator = createValidator(); // expensive; do it once
const { valid, errors } = validateSurface(validator, surface, surfaceId);
```

Underneath, Ajv runs with `strict: false`, draft 2020-12 and `ajv-formats` — the same combination the A2UI reference validator uses. Anything else silently changes what counts as valid: strict mode rejects the specification's own schemas, and registering the catalog under a different URI leaves every component unchecked while still returning `true`. The catalog's references to A2UI types are relative, as 1.0 requires, so it is registered with its `$id` replaced by that URI — what A2UI's own test runner does.

Two consequences worth knowing before you rely on the result:

- **The data model is not checked.** A2UI leaves `updateDataModel.value` untyped, because the message may target a path inside the model where a scalar is legal. A valid surface can still carry a nonsense data model; that check belongs to whatever validates the envelope.
- **The errors are raw Ajv.** The wire schema is a `oneOf` over the message kinds, so one bad component fails every branch and Ajv reports all of them. Each error names the message it came from, which is enough to read the list — not enough to show a developer. The one message rewritten is a component `id` that is not an identifier, because Ajv would print the Unicode regex instead of the id.

`ajv` and `ajv-formats` are optional peer dependencies: importing the catalog itself pulls in nothing, and only `@nibify/catalog/validator` needs them.

The rules handed to the agent alongside the schema are the catalog's own `instructions`, in Markdown, where A2UI 1.0 puts them. The `json` example in them is validated by the tests.

## Layout

```
catalog.json    the catalog, its instructions included
src/            reference implementations: version derivation, and the validator
examples/       the PRD §6.1 approve/reject surface, its message sequence, its answer
test/           the executable definition of "this catalog works"
vendor/         the A2UI schemas, Apache-2.0 — see vendor/a2ui/README.md
```

```sh
pnpm install && pnpm --filter @nibify/catalog test
```

The npm major is the catalog major: `@nibify/catalog@2` is the v2 catalog.

**ADRs are cited by number and title, never by path.** The decision records live in the private repo — ADR-0005 is where that boundary is drawn — so a relative link to one would resolve for nobody who reads this package. `test/references.test.mjs` fails on a path that would not survive, because a rule this easy to forget does not survive as a sentence in a README.
