import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { runsAsAgentTool, waitOutputs } from '../nodes/Nibify/tool.ts';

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

describe('waitOutputs', () => {
  const expired = { status: 'expired' };
  const answered = { status: 'answered', action: 'approve' };

  test('on the canvas, Not Answered and Answered are two outputs', () => {
    assert.deepEqual(waitOutputs('n8n-nodes-nibify.nibify', [], [answered]), [[], [answered]]);
  });

  test('as a tool, the answer goes out of the first output, the one the agent reads', () => {
    assert.deepEqual(waitOutputs('n8n-nodes-nibify.nibifyTool', [], [answered]), [[answered]]);
    assert.deepEqual(waitOutputs('n8n-nodes-nibify.nibifyTool', [expired], []), [[expired]]);
  });
});
