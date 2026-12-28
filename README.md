# nibify-sdk

The open half of [Nibify](https://github.com/nibify): the component catalog, the A2UI envelope spec, the contracts between Nibify and agents, and the TypeScript SDK — everything a builder reads before deciding to trust the thing. MIT.

The other half — backend, Flutter app, dashboard, marketing site — is closed and not self-hostable. That is a product decision, not an oversight: the backend is the only thing that can ever be charged for, and self-hosting it would cost Docker, configuration, documented migrations and support before there is a single user.

> **Early.** Both packages are on npm. `@nibify/sdk` 2.0 is a prerelease on the `next` tag; `latest` is still 0.2.1, for the API 2.0 replaces.

The package READMEs are what npm shows, so they stay short and point at the documentation, <https://nibify.app/docs>. This README is for whoever works on the code.

## The workspace

pnpm workspaces, Node LTS (24). No Turborepo: there is no build graph to schedule — the packages are independent by construction, and `pnpm -r` is the whole story.

```
catalog/            `@nibify/catalog`
contracts/          the contracts between Nibify and agents, copied from the backend
packages/sdk-ts/    `@nibify/sdk`
```

**The contracts are the hinge.** `contracts/nibify-mcp-v1.json` describes the three tools of the Nibify MCP (`ask`, `notify`, `unmet`) and `contracts/nibify-message-v1.json` the `NibifyMessage`, what Nibify sends an agent. Both are generated from the backend's Zod schemas and copied here by a pull request from the private repo, so a contract change is a diff someone reads; never edit them by hand. Version 1 grows only by additions.

**Types are generated, the client is written by hand.** `pnpm --filter @nibify/sdk generate` writes the SDK's types from `contracts/`. Never edit the generated file: the contract test fails when it falls behind the contracts, or when a tool of the contract is not a method of the client.

**The catalog is written here.** From v2 its only source is `catalog/`, published as `@nibify/catalog`, and the private repo consumes it from npm. Its tests run with the rest under `pnpm -r test`.

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
```

## The configs are copies, and that is deliberate

`tsconfig.base.json`, `eslint.config.mjs`, `eslint.adherence.mjs` and `.prettierrc.json` are **byte-for-byte copies** of the files at the root of the private repo. A published `@nibify/eslint-config` would drop drift to zero, but it would put the closed repo behind a release of the open one for every tweak to a rule; with two consumers the trade does not pay.

The copy has a visible cost and it is not hidden: `eslint.config.mjs` carries blocks that match nothing here — the design-system adherence selectors, the NestJS import boundaries — and `tsconfig.base.json` carries decorator options no package here uses. They stay, because a file that differs is a file whose drift nobody can see.

`eslint.adherence.mjs` is the newest of the four and the one to be careful with: `eslint.config.mjs` imports it, so it is not optional here — without it the lint fails to load at all. On the other side it is generated from the `.d.ts` of the private design-system components and regenerating it has to produce an empty diff; here there is no generator and nothing to generate from, so it is copied like the rest and edited on neither side. `diff` against the private repo is the check, and CI running the same four commands on both sides is what makes it worth having.

## Publishing

Packages are published by [a GitHub Action with a provenance statement](.github/workflows/publish.yml), never from a laptop. Auth is npm trusted publishing (OIDC), so there is no token anywhere. The workflow file's comments hold the three things that are easy to get wrong.

## Issues

Issues about the catalog, the contracts or the SDK belong **here** — external contributors cannot open issues on a private repo. Everything else (backend, app, dashboard, site) lives in the private repo and is tracked there.
