# Changelog

## 0.1.2

**Ask & Wait works as an AI Agent's tool** ([#86](https://github.com/nibify/nibify-sdk/issues/86)). The agent's execution pauses until the person answers, and the agent gets the answer as the tool's result: its `status`, and for an answer the `action` and `context`. As a tool the node has one output, where on the canvas it has Not Answered and Answered. 0.1.1 refused Ask & Wait as a tool; that refusal is gone.

## 0.1.1

The node can be an AI Agent's tool. **Send Notification**, **Cancel** and **Nudge** work as tools; **Ask & Wait** refuses with an error when an agent calls it, until it's been tested there ([#86](https://github.com/nibify/nibify-sdk/issues/86)).

The rest gets the package ready for n8n's verification:

- The published `package.json` names `@nibify/catalog` with a real version range, where 0.1.0 had the workspace's `workspace:^2.0.0`.
- `@n8n/node-cli` is a devDependency, as n8n asks of community nodes it reviews.
- The README says how to install a node n8n hasn't verified yet, and links an example workflow you can import.

## 0.1.0

The first release of the node: **Ask & Wait**, **Send Notification**, **Cancel** and **Nudge**. `0.0.1` and `0.0.2` were empty placeholders.

**Surfaces are written for the Nibify catalog v2, which is A2UI 1.0.** A surface pasted in **Composition: JSON** binds with `{"@path": "/note"}` where A2UI 0.9 wrote `{"path": "/note"}`, titles with `"text": "#### Title"` where it wrote `"variant": "h4"`, and checks a field with `"@checks"` where it wrote `"validationRegexp"`. **Composition: Simple** writes the title as a Markdown heading.
