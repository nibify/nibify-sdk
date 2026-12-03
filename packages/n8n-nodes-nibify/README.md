# n8n-nodes-nibify

The Nibify community node for n8n: ask a person on their phone and wait for the answer, or send them a notification. Four operations: **Ask & Wait**, **Send Notification**, **Cancel** and **Nudge**.

## Set up

1. Install the community node `n8n-nodes-nibify` from **Settings → Community nodes**. n8n installs a community node it hasn't verified only when the instance runs with `N8N_UNVERIFIED_PACKAGES_ENABLED=true`, so set it until this one is verified.
2. Add a **Nibify API** credential: your project's **API Key** (`sk_live_…`), its **Signing Secret** (`whsec_…`, shown in the Nibify dashboard), and the **Base URL** `https://api.nibify.app`.
3. Make sure the Nibify API can reach n8n on its webhook URL (`WEBHOOK_URL`): that is how a waiting workflow resumes.

## Ask & Wait

Add a Nibify node with **Ask & Wait** and **Composition: Simple**:

| Field | Value |
| --- | --- |
| Sender Name | `invoice-flow` |
| Title | `Kiwi Studio invoice: $1,240, due Oct 30` |
| Text | `Read from the PDF. File it as consulting, or fix it first.` |
| Buttons | **File it** → `file` · **Fix it** → `fix` |

The workflow pauses without holding a worker. When the person presses **File it**, it resumes from the **Answered** output with `action: "file"`; an expired, dismissed or cancelled request resumes from **Not Answered** with its `status`.

**Composition: JSON** takes a surface of the Nibify catalog v2, which is A2UI 1.0: a binding is `{"@path": "/note"}` where 0.9 wrote `{"path": "/note"}`, a title is `"text": "#### Title"` where it was `"variant": "h4"`, and a field is checked with `"@checks"` where it had `"validationRegexp"`. See the [CHANGELOG](CHANGELOG.md).

## In an AI Agent

Connect the node to an AI Agent's **Tools**. With **Ask & Wait**, the agent's execution pauses until the person answers, and the agent gets the answer as the tool's result: `status`, and for an answer the `action` and `context`. Let the model write the question with `$fromAI()`, such as `{{ $fromAI('title', 'The question for the person') }}`, and say in the tool's description what each button's action means. **Send Notification**, **Cancel** and **Nudge** work as tools too.

## Example workflow

[`approve-an-invoice.workflow.json`](https://github.com/nibify/nibify-sdk/blob/main/packages/n8n-nodes-nibify/examples/approve-an-invoice.workflow.json) is the table above as a workflow: a webhook receives the invoice, Ask & Wait asks about it with a 24-hour deadline, in a thread per vendor, and the two outputs lead to placeholders for what you do next. Import it from the workflow menu (**Import from File**), then pick your Nibify credential in the node.

- [Quickstart](https://nibify.app/docs/quickstart): the first request, in a few minutes.
- [n8n guide](https://nibify.app/docs/n8n-ask-and-wait): JSON surfaces, both outputs, expiry, Cancel and Nudge.

Code, catalog and SDK: <https://github.com/nibify/nibify-sdk> · MIT License.
