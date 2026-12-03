/** Whether the node runs as an AI Agent's tool: n8n gives a tool a node type ending in `Tool`. */
export function runsAsAgentTool(nodeType: string): boolean {
  return nodeType.split('.').pop()?.endsWith('Tool') ?? false;
}

/** An AI Agent reads a tool's result from its first output only: as a tool, Ask & Wait's two go out of that one. */
export function waitOutputs<T>(nodeType: string, notAnswered: T[], answered: T[]): T[][] {
  return runsAsAgentTool(nodeType) ? [[...notAnswered, ...answered]] : [notAnswered, answered];
}
