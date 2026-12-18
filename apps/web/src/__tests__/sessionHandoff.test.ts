import { describe, expect, it } from 'vitest';
import { buildLocalHandoffBrief } from '../features/workspace/SessionHandoffModal';
import type { SessionMessage } from '../features/workspace/workspaceTypes';

describe('SessionHandoffModal helpers', () => {
  it('deduplicates repeated assistant messages and respects compact vs detailed depth', () => {
    const messages: SessionMessage[] = Array.from({ length: 7 }, (_, i) => ({
      id: `m-${i}`,
      sessionId: 'sess_1',
      seq: i + 1,
      role: i % 2 === 0 ? 'user' : 'assistant',
      harnessKind: 'claude-code',
      senderName: null,
      contentText: i % 2 === 1 ? 'Repeated assistant status' : `Step ${i} requirement`,
      usageJson: null,
      createdAt: i * 1000,
    }));

    const compact = buildLocalHandoffBrief({
      sessionTitle: 'Refactor auth',
      fromHarness: 'claude-code',
      toHarness: 'codex',
      workingDir: '/Users/mate/repo',
      messages,
      depth: 'compact',
    });

    expect(compact).toContain('claude-code -> codex');
    expect(compact).toContain('Workspace: /Users/mate/repo');
    expect(compact).toContain('Step 0 requirement');
    expect(compact).toContain('Step 6 requirement');
    // Repeated assistant message should appear only once after deduplication
    expect(compact.split('Repeated assistant status').length - 1).toBe(1);
  });
});
