import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { runsAsAgentTool } from '../nodes/Nibify/tool.ts';

describe('runsAsAgentTool', () => {
  test('the node on the canvas is not a tool', () => {
    assert.equal(runsAsAgentTool('n8n-nodes-nibify.nibify'), false);
  });

  test('the node an AI Agent calls is, by the type n8n gives it', () => {
    assert.equal(runsAsAgentTool('n8n-nodes-nibify.nibifyTool'), true);
  });

  test('only the last segment of the type counts', () => {
    assert.equal(runsAsAgentTool('n8n-nodes-tool.nibify'), false);
  });
});
