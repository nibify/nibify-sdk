/**
 * The types of the two contracts in `contracts/`: the arguments of the Nibify MCP's tools and the
 * `NibifyMessage`. `pnpm generate` writes them; `test/contract.test.ts` compares.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { compile, type JSONSchema } from 'json-schema-to-typescript';
import prettier from 'prettier';

export const MCP_CONTRACT_PATH = fileURLToPath(
  new URL('../../../contracts/nibify-mcp-v1.json', import.meta.url),
);
export const MESSAGE_CONTRACT_PATH = fileURLToPath(
  new URL('../../../contracts/nibify-message-v1.json', import.meta.url),
);
export const TYPES_PATH = fileURLToPath(new URL('../src/generated/contracts.ts', import.meta.url));

const BANNER =
  '// Generated from contracts/ by `pnpm generate`. Do not edit: the contract test compares.\n\n';

export interface McpContract {
  tools: { name: string; title?: string; description?: string; inputSchema: JSONSchema }[];
}

export interface Contracts {
  mcp: McpContract;
  message: JSONSchema;
}

export async function readContracts(): Promise<Contracts> {
  const [mcp, message] = await Promise.all([
    readFile(MCP_CONTRACT_PATH, 'utf8'),
    readFile(MESSAGE_CONTRACT_PATH, 'utf8'),
  ]);
  return { mcp: JSON.parse(mcp) as McpContract, message: JSON.parse(message) as JSONSchema };
}

export const argumentsTypeOf = (tool: string): string =>
  `${tool.charAt(0).toUpperCase()}${tool.slice(1)}Arguments`;

const OPTIONS = {
  bannerComment: '',
  format: false,
  additionalProperties: false,
  strictIndexSignatures: true,
  unknownAny: true,
  maxItems: -1,
} as const;

export async function generateTypes({ mcp, message }: Contracts): Promise<string> {
  const parts: string[] = [];
  for (const tool of mcp.tools) {
    const name = argumentsTypeOf(tool.name);
    const schema: JSONSchema = {
      ...tool.inputSchema,
      title: name,
      description: [tool.title, tool.description].filter(Boolean).join('\n\n'),
    };
    parts.push(await compile(schema, name, OPTIONS));
  }
  parts.push(await compile(message, 'NibifyMessage', OPTIONS));
  parts.push(
    `export const TOOL_NAMES = ${JSON.stringify(mcp.tools.map((tool) => tool.name))} as const;\n`,
  );

  const options = await prettier.resolveConfig(TYPES_PATH);
  return prettier.format(BANNER + parts.join('\n'), { ...options, filepath: TYPES_PATH });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFile(TYPES_PATH, await generateTypes(await readContracts()));
  console.log(`wrote ${TYPES_PATH}`);
}
