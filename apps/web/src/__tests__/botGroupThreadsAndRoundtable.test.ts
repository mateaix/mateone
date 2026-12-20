import { describe, expect, it } from 'vitest';
import {
  filterGroupMessages,
  partitionGroupThreads,
} from '../features/bots/botGroupThreads';
import {
  formatGroupMinutesMarkdown,
  slugifyGroupFilename,
} from '../features/bots/groupMinutesExport';
import type { BotGroupMessage, NormalizedBotProfile } from '../features/bots/companionTypes';

const makeMsg = (overrides: Partial<BotGroupMessage>): BotGroupMessage => ({
  id: overrides.id ?? 'm1',
  groupId: 'g1',
  threadRootId: overrides.threadRootId ?? null,
  senderType: overrides.senderType ?? 'user',
  senderId: overrides.senderId ?? 'user',
  contentText: overrides.contentText ?? 'hello',
  metadataJson: '{}',
  createdAt: overrides.createdAt ?? 1000,
});

describe('Round 3: Group threads, filtering, and Markdown minutes export', () => {
  it('partitions root messages and computes thread summaries accurately', () => {
    const msgs: BotGroupMessage[] = [
      makeMsg({ id: 'r1', contentText: 'Should we split the service?', createdAt: 100 }),
      makeMsg({
        id: 't1',
        threadRootId: 'r1',
        senderType: 'bot',
        senderId: 'b1',
        contentText: 'Keep it modular first.',
        createdAt: 200,
      }),
      makeMsg({
        id: 't2',
        threadRootId: 'r1',
        senderType: 'bot',
        senderId: 'b2',
        contentText: 'Agreed, revisit after load tests.',
        createdAt: 300,
      }),
      makeMsg({ id: 'r2', senderType: 'bot', senderId: 'b1', contentText: 'Unthreaded update', createdAt: 400 }),
    ];

    const part = partitionGroupThreads(msgs);
    expect(part.rootMessages.map((m) => m.id)).toEqual(['r1', 'r2']);
    expect(part.repliesByRootId.r1).toHaveLength(2);
    expect(part.threadSummariesByRootId.r1.replyCount).toBe(2);
    expect(part.threadSummariesByRootId.r1.responderIds).toEqual(['b1', 'b2']);
    expect(part.threadSummariesByRootId.r1.latestExcerpt).toContain('revisit after load tests');

    const threaded = filterGroupMessages(part.rootMessages, {
      query: '',
      senderId: 'all',
      threadedOnly: true,
      repliesByRootId: part.repliesByRootId,
    });
    expect(threaded.map((m) => m.id)).toEqual(['r1']);

    const byReplyKeyword = filterGroupMessages(part.rootMessages, {
      query: 'load tests',
      senderId: 'all',
      threadedOnly: false,
      repliesByRootId: part.repliesByRootId,
    });
    expect(byReplyKeyword.map((m) => m.id)).toEqual(['r1']);
  });

  it('exports readable Markdown meeting minutes with indented thread replies and plans', () => {
    const botMap = new Map<string, NormalizedBotProfile>([
      [
        'b1',
        {
          id: 'b1',
          name: 'Architect',
          rolePrompt: null,
          systemInstructions: null,
          defaultHarness: 'claude-code',
          defaultModel: null,
          version: 1,
          isCloud: false,
          createdAt: 1,
          updatedAt: 1,
          avatar: {
            emoji: '📐',
            color: 'indigo',
            status: 'active',
            canonicalSessionId: null,
            linkedWorkspace: null,
            starterPrompts: [],
          },
          capabilities: { permissionPolicy: 'default', memoryEnabled: true },
          skills: [],
          raw: { id: 'b1', name: 'Architect', defaultHarness: 'claude-code' },
        },
      ],
    ]);

    const md = formatGroupMinutesMarkdown({
      group: { id: 'g1', accountId: 'local', name: 'Architecture Sync', description: 'Weekly review', createdAt: 1, updatedAt: 1 },
      members: [{ groupId: 'g1', botId: 'b1', role: 'lead', joinedAt: 1 }],
      botMap,
      rootMessages: [makeMsg({ id: 'r1', contentText: 'Review caching strategy', createdAt: 1000 })],
      repliesByRootId: {
        r1: [makeMsg({ id: 't1', threadRootId: 'r1', senderType: 'bot', senderId: 'b1', contentText: 'Use bounded LRU.', createdAt: 2000 })],
      },
      plans: [
        {
          plan: { id: 'p1', groupId: 'g1', title: 'Cache Rollout', status: 'ACTIVE', createdAt: 1, updatedAt: 1 },
          steps: [{ id: 's1', planId: 'p1', seq: 1, description: 'Add benchmarks', assigneeBotId: 'b1', status: 'COMPLETED', updatedAt: 2 }],
        },
      ],
    });

    expect(md).toContain('# Architecture Sync');
    expect(md).toContain('> **Architect**: Use bounded LRU.');
    expect(md).toContain('- [x] 1. Add benchmarks — *Architect* (`COMPLETED`)');
    expect(slugifyGroupFilename('Architecture Sync')).toBe('mateone-group-architecture-sync.md');
  });
});
