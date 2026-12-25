import { describe, expect, it } from 'vitest';
import {
  deriveLatestSessionPlan,
  extractTodosFromMarkdown,
  stripInlineMarkdown,
} from '../features/workspace/planTodoProjection';
import type { SessionMessage } from '../features/workspace/workspaceTypes';
import {
  extractCleanToolTarget,
  formatToolCallDisplay,
  formatToolInputForModal,
} from '../features/workspace/toolCallDisplay';

describe('CLI execution precision and tool display hygiene', () => {
  it('never leaks raw JSON from subagent/explore tool calls and deduplicates titles', () => {
    const rawJson = JSON.stringify({
      description: '探索周报相关代码',
      prompt: '我需要为"团队周报自动汇总"功能写一份 PRD\n1. 查看现有数据结构',
      subagent_type: 'explore',
    });

    const dup = formatToolCallDisplay({
      name: 'Launching explore agent: 探索周报相关代码',
      input: rawJson,
    });
    expect(dup.primary).toBe('Launching explore agent: 探索周报相关代码');
    expect(dup.primary).not.toContain('{');
    expect(dup.primary).not.toContain('"description"');

    const withDesc = formatToolCallDisplay({
      name: 'Agent',
      input: rawJson,
    });
    expect(withDesc.primary).toBe('Agent: 探索周报相关代码');
    expect(withDesc.primary).not.toContain('{');
  });

  it('treats unknown JSON objects as metadata blobs instead of appending raw JSON', () => {
    const target = extractCleanToolTarget('{"opaque_flag":true,"internal_id":42}');
    expect(target.isMetadataBlob).toBe(true);

    const display = formatToolCallDisplay({
      name: 'custom_mcp_tool',
      input: '{"opaque_flag":true,"internal_id":42}',
    });
    expect(display.primary).toBe('custom_mcp_tool');
    expect(display.primary).not.toContain('{');
  });

  it('formats subagent JSON inputs cleanly for inspection modal', () => {
    const formatted = formatToolInputForModal(
      'Launching explore agent: 探索周报相关代码',
      JSON.stringify({
        description: '探索周报相关代码',
        prompt: '检查现有接口定义',
        subagent_type: 'explore',
      }),
    );
    expect(formatted.isJson).toBe(false);
    expect(formatted.text).toContain('Agent: explore');
    expect(formatted.text).toContain('Task: 探索周报相关代码');
    expect(formatted.text).toContain('Prompt:\n检查现有接口定义');
    expect(formatted.text).not.toContain('{"');
  });

  it('handles truncated subagent JSON previews without leaking braces', () => {
    const truncated =
      '{"description":"Analyze auth flow","prompt":"Check how tokens are refreshed...';
    const display = formatToolCallDisplay({
      name: 'Task',
      input: truncated,
    });
    expect(display.primary).toBe('Task: Analyze auth flow');
    expect(display.primary).not.toContain('{');
  });

  it('strips inline markdown from plan checklist items and avoids stale turn inheritance', () => {
    expect(stripInlineMarkdown('**按时生成**：以 [团队时区](https://example.com) 为准，保持 `幂等`')).toBe(
      '按时生成：以 团队时区 为准，保持 幂等',
    );

    const mdItems = extractTodosFromMarkdown(
      '- [ ] **按时生成**：以团队时区为准\n- [ ] *幂等校验*：重复触发不产生双份',
    );
    expect(mdItems?.map((i) => i.text)).toEqual([
      '按时生成：以团队时区为准',
      '幂等校验：重复触发不产生双份',
    ]);

    const mkMsg = (id: string, seq: number, contentText: string): SessionMessage => ({
      id,
      sessionId: 's1',
      seq,
      role: 'assistant',
      harnessKind: 'kimi-code',
      senderName: 'kimi-code',
      contentText,
      toolCallsJson: null,
      usageJson: null,
      createdAt: Date.now(),
    });

    // Latest assistant turn has NO markdown checklist -> stale Turn 1 checklist must not stay pinned.
    const staleCheck = deriveLatestSessionPlan({
      persistedMessages: [
        mkMsg('m1', 1, '- [ ] **按时生成**：旧 PRD 项\n- [ ] **异常态**：旧 PRD 项'),
        mkMsg('m2', 2, '```html\n<!doctype html><html><body>Prototype</body></html>\n```'),
      ],
      liveTools: [],
      streamBuffer: '',
    });
    expect(staleCheck).toBeNull();
  });
});
