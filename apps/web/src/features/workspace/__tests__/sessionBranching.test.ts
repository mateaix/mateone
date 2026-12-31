import { afterEach, describe, expect, it, vi } from 'vitest';
import { forkSessionAtMessagePure } from '../sessionBranching';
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
