import { describe, expect, it } from 'vitest';
import { estimateSessionContextUsage } from '../features/workspace/contextCompaction';
import { splitProcessNoteSegments } from '../features/workspace/InlineProcessNoteText';
import {
  completeToolCall,
  parsePersistedToolCalls,
  TOOL_INPUT_PREVIEW_MAX_CHARS,
  TOOL_OUTPUT_PREVIEW_MAX_CHARS,
  upsertToolCall,
} from '../features/workspace/workspaceTypes';

describe('Wave 2 tool payload fidelity, process note code spans, and monotonic context ring', () => {
  it('preserves long inputPreview and outputPreview beyond legacy 240/320 char caps', () => {
    const longInput = `{"command":"git log -5 --oneline","cwd":"/repo/${'a'.repeat(520)}"}`;
    const longOutput = Array.from(
      { length: 8 },
      (_, idx) => `${(idx + 1).toString(16).padStart(7, '0')} feat(core): full commit line ${idx + 1} ${'x'.repeat(60)}`,
    ).join('\n');
    expect(longInput.length).toBeGreaterThan(500);
    expect(longOutput.length).toBeGreaterThan(600);

    const parsed = parsePersistedToolCalls(
      JSON.stringify([
        {
          toolCallId: 'tc_long',
          toolName: 'command_execution',
          inputPreview: longInput,
          outputPreview: longOutput,
          status: 'done',
        },
      ]),
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0].inputPreview).toBe(longInput);
    expect(parsed[0].outputPreview).toBe(longOutput);

    const oversized = parsePersistedToolCalls(
      JSON.stringify([
        {
          toolCallId: 'tc_over',
          toolName: 'command_execution',
          inputPreview: 'i'.repeat(TOOL_INPUT_PREVIEW_MAX_CHARS + 500),
          outputPreview: 'o'.repeat(TOOL_OUTPUT_PREVIEW_MAX_CHARS + 500),
          status: 'done',
        },
      ]),
    );
    expect(oversized[0].inputPreview.length).toBe(TOOL_INPUT_PREVIEW_MAX_CHARS);
    expect(oversized[0].outputPreview?.length).toBe(TOOL_OUTPUT_PREVIEW_MAX_CHARS);
  });

  it('keeps live tool input preview intact while storing outputPreview separately', () => {
    const started = upsertToolCall([], {
      toolCallId: 'tc_1',
      toolName: 'command_execution',
      inputPreview: 'git log -5 --oneline',
    });
    const finished = completeToolCall(started, {
      toolCallId: 'tc_1',
      toolName: 'command_execution',
      outputPreview: 'e80f974 first commit\n2eeee76 second commit',
      isError: false,
    });
    expect(finished).toHaveLength(1);
    expect(finished[0].status).toBe('done');
    expect(finished[0].preview).toBe('git log -5 --oneline');
    expect(finished[0].outputPreview).toBe('e80f974 first commit\n2eeee76 second commit');
  });

  it('splits inline backtick code spans cleanly without raw backticks', () => {
    const segments = splitProcessNoteSegments('Inspecting `src/main.rs` and `Cargo.toml` for clues.');
    expect(segments).toEqual([
      { text: 'Inspecting ', isCode: false },
      { text: 'src/main.rs', isCode: true },
      { text: ' and ', isCode: false },
      { text: 'Cargo.toml', isCode: true },
      { text: ' for clues.', isCode: false },
    ]);
    expect(segments.some((s) => s.text.includes('`'))).toBe(false);
  });

  it('keeps session context usage monotonic when a switched engine reports fewer tokens', () => {
    const beforeSwitch = estimateSessionContextUsage([
      { role: 'user', contentText: 'Analyze repository layout.' },
      {
        role: 'assistant',
        contentText: 'Found main crate.',
        usageJson: JSON.stringify({ inputTokens: 20_000, outputTokens: 1_760 }),
      },
    ]);
    expect(beforeSwitch.percent).toBe(17);

    const afterSwitch = estimateSessionContextUsage([
      { role: 'user', contentText: 'Analyze repository layout.' },
      {
        role: 'assistant',
        contentText: 'Found main crate.',
        usageJson: JSON.stringify({ inputTokens: 20_000, outputTokens: 1_760 }),
      },
      { role: 'user', contentText: 'Summarize first commit.' },
      {
        role: 'assistant',
        contentText: 'Optimized shared buffer cloning.',
        usageJson: JSON.stringify({ inputTokens: 17_000, outputTokens: 900 }),
      },
    ]);
    expect(afterSwitch.percent).toBeGreaterThanOrEqual(beforeSwitch.percent);
  });
});
