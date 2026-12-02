/** Whether the node runs as an AI Agent's tool: n8n gives a tool a node type ending in `Tool`. */
export function runsAsAgentTool(nodeType: string): boolean {
  return nodeType.split('.').pop()?.endsWith('Tool') ?? false;
}
