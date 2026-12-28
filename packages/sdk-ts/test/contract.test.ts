/** The SDK against the two contracts in `contracts/`, and its version against package.json. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import {
  argumentsTypeOf,
  generateTypes,
  readContracts,
  TYPES_PATH,
} from '../scripts/contract-types.ts';
import { TOOL_NAMES } from '../src/generated/contracts.ts';
import { Nibify, SDK_VERSION } from '../src/index.ts';

test('the committed types are what the contracts generate', async () => {
  const committed = (await readFile(TYPES_PATH, 'utf8')).split('\n');
  const generated = (await generateTypes(await readContracts())).split('\n');
  const line = generated.findIndex((text, index) => text !== committed[index]);
  assert.ok(
    line === -1 && committed.length === generated.length,
    `src/generated/contracts.ts is behind contracts/ from line ${line + 1}: ` +
      `${JSON.stringify(committed[line])} should be ${JSON.stringify(generated[line])}. ` +
      'Run `pnpm generate`.',
  );
});

test("a tool's argument added in the contract changes the generated types", async () => {
  const contracts = await readContracts();
  const changed = structuredClone(contracts);
  const ask = changed.mcp.tools.find((tool) => tool.name === 'ask');
  assert.ok(ask?.inputSchema.properties);
  ask.inputSchema.properties['handoff'] = { type: 'boolean', description: 'x' };
  const types = await generateTypes(changed);
  assert.notEqual(types, await generateTypes(contracts));
  assert.match(types, /handoff\?: boolean/);
});

test('a field added to the NibifyMessage changes the generated types', async () => {
  const contracts = await readContracts();
  const changed = structuredClone(contracts);
  assert.ok(changed.message.properties);
  changed.message.properties['locale'] = { type: 'string' };
  assert.match(await generateTypes(changed), /locale\?: string/);
});

test('every tool of the contract is a method of the client, with its arguments type', async () => {
  const methods = new Set(Object.getOwnPropertyNames(Nibify.prototype));
  const types = await readFile(TYPES_PATH, 'utf8');
  for (const tool of TOOL_NAMES) {
    assert.ok(methods.has(tool), `Nibify has no ${tool}()`);
    assert.match(types, new RegExp(`export interface ${argumentsTypeOf(tool)} \\{`));
  }
});

test('the version the client announces is the package version', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  assert.equal(SDK_VERSION, pkg.version);
});
