import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractPreservedPromptBlocks, forkSessionAtMessagePure } from '../sessionBranching';
import type { SessionDetailView } from '../workspaceTypes';

describe('forkSessionAtMessagePure', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('preserves toolCallsJson and copies tool-only assistant messages', async () => {
    const postedMessages: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/sessions') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              session: { id: 'sess_fork_1', title: 'Demo (Fork)' },
              inboxSection: 'working',
              priorityRank: 0,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/messages') && init?.method === 'POST') {
        postedMessages.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>);
        return new Response(
          JSON.stringify({ success: true, data: { id: `m_${postedMessages.length}` } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    });

    const toolCallsJson = JSON.stringify([
      {
        toolCallId: 'tc_1',
        toolName: 'ssh_metrics_collect',
        inputPreview: '{"hostId":"h1"}',
        outputPreview: 'cpu=12%',
        status: 'done',
      },
    ]);

    const detail: SessionDetailView = {
      session: {
        session: {
          id: 'sess_src',
          title: 'Demo',
          harnessKind: 'claude-code',
          modelId: null,
          providerId: null,
          workingDir: '/repo',
          status: 'active',
          updatedAt: 100,
        },
        inboxSection: 'working',
        priorityRank: 0,
      },
      messages: [
        {
          id: 'u1',
          sessionId: 'sess_src',
          seq: 1,
          role: 'user',
          harnessKind: 'claude-code',
          senderName: 'User',
          contentText: 'Check server load',
          usageJson: null,
          createdAt: 101,
        },
        {
          id: 'a1',
          sessionId: 'sess_src',
          seq: 2,
          role: 'assistant',
          harnessKind: 'claude-code',
          senderName: 'Claude',
          contentText: '',
          toolCallsJson,
          usageJson: null,
          createdAt: 102,
        },
      ],
    };

    const result = await forkSessionAtMessagePure({ detail, upToSeq: 2, locale: 'en' });
    expect(result.id).toBe('sess_fork_1');
    expect(postedMessages).toHaveLength(2);
    expect(postedMessages[1]).toMatchObject({
      role: 'assistant',
      contentText: '',
      toolCallsJson,
    });
  });
});

describe('extractPreservedPromptBlocks', () => {
  it('restores quotes, file/pasted chips, and preserves extra-dir tags', () => {
    const raw = [
      '<quote>\nMust preserve backwards compatibility\n</quote>',
      '<attached-file path="/repo/src/app.ts" lines="12">const x = 1;</attached-file>',
      '<pasted-text label="error.log" lines="3">boom</pasted-text>',
      '<extra-dir path="/shared/lib"></extra-dir>',
      'Please refactor this safely',
    ].join('\n\n');

    const res = extractPreservedPromptBlocks(raw);
    expect(res.bodyText).toBe('Please refactor this safely');
    expect(res.quoteText).toBe('Must preserve backwards compatibility');
    expect(res.preservedPrefix).toContain('<extra-dir path="/shared/lib"></extra-dir>');
    expect(res.attachmentChips.map((c) => c.type)).toEqual(['local-file', 'pasted-text']);
    expect(res.attachmentChips[0]).toMatchObject({
      label: '/repo/src/app.ts',
      path: '/repo/src/app.ts',
      content: 'const x = 1;',
      lineCount: 12,
    });
    expect(res.attachmentChips[1]).toMatchObject({
      label: 'error.log',
      content: 'boom',
      lineCount: 3,
    });
  });
});
