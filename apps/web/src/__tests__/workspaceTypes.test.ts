import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CWD,
  completeToolCall,
  deriveSessionTitle,
  getStoredWorkspaceRoot,
  parseUsageBadge,
  splitThinkingSegments,
  upsertToolCall,
} from '../features/workspace/workspaceTypes';

describe('splitThinkingSegments', () => {
  it('extracts closed and streaming thinking blocks cleanly', () => {
    const closed = splitThinkingSegments('<think>plan A</think>\nFinal answer');
    expect(closed.thinkingBlocks).toEqual([{ text: 'plan A', closed: true }]);
    expect(closed.body).toBe('Final answer');

    const open = splitThinkingSegments('<think>streaming thought');
    expect(open.thinkingBlocks).toEqual([{ text: 'streaming thought', closed: false }]);
    expect(open.body).toBe('');
  });

  it('preserves literal <think> tags inside fenced code blocks and inline backticks', () => {
    const fenced = [
      'Here is an example:',
      '```xml',
      '<think>internal scratchpad</think>',
      '```',
      'And inline `<think>inline</think>` stays untouched.',
    ].join('\n');

    const parsed = splitThinkingSegments(fenced);
    expect(parsed.thinkingBlocks).toEqual([]);
    expect(parsed.body).toContain('<think>internal scratchpad</think>');
    expect(parsed.body).toContain('`<think>inline</think>`');
  });
});

describe('workspaceTypes helpers', () => {
  it('parses usage badge metadata safely', () => {
    const parsed = parseUsageBadge(
      JSON.stringify({
        live: true,
        engine: 'local-cli/opencode',
        model: 'mateone/gemma4:latest',
        inputTokens: 120,
        outputTokens: 45,
        costUsdMicros: 1500,
        companionName: 'Architect',
      }),
    );
    expect(parsed).toMatchObject({
      live: true,
      engine: 'local-cli/opencode',
      model: 'mateone/gemma4:latest',
      inputTokens: 120,
      outputTokens: 45,
      costUsdMicros: 1500,
      companionName: 'Architect',
      cloudUnconfigured: false,
    });
    expect(parseUsageBadge('{invalid')).toBeNull();
  });

  it('derives concise session titles and falls back to portable DEFAULT_CWD', () => {
    expect(deriveSessionTitle('   ')).toBe('New Chat');
    expect(deriveSessionTitle('  Explain   Rust   Pin  ')).toBe('Explain Rust Pin');
    expect(deriveSessionTitle('a'.repeat(50))).toBe(`${'a'.repeat(36)}...`);
    expect(DEFAULT_CWD).toBe('.');
    expect(getStoredWorkspaceRoot()).toBe('.');
  });

  it('upserts and completes live tool calls immutably', () => {
    const started = upsertToolCall([], {
      toolCallId: 'tc_1',
      toolName: 'read_file',
      inputPreview: '{"path":"README.md"}',
    });
    expect(started).toEqual([
      { id: 'tc_1', name: 'read_file', status: 'running', preview: '{"path":"README.md"}' },
    ]);

    const finished = completeToolCall(started, {
      toolCallId: 'tc_1',
      toolName: 'read_file',
      outputPreview: 'ok',
      isError: false,
    });
    expect(finished).toEqual([
      {
        id: 'tc_1',
        name: 'read_file',
        status: 'done',
        preview: '{"path":"README.md"}',
        outputPreview: 'ok',
      },
    ]);
  });
});
