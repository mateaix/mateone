import type { BotGroupMessage } from './companionTypes';

export interface GroupThreadSummary {
  rootId: string;
  replyCount: number;
  responderIds: string[];
  latestReplyAt: number;
  latestExcerpt: string;
}

export interface PartitionedGroupThreads {
  rootMessages: BotGroupMessage[];
  repliesByRootId: Record<string, BotGroupMessage[]>;
  threadSummariesByRootId: Record<string, GroupThreadSummary>;
}

export function partitionGroupThreads(messages: BotGroupMessage[]): PartitionedGroupThreads {
  const rootMessages: BotGroupMessage[] = [];
  const repliesByRootId: Record<string, BotGroupMessage[]> = {};
  const rootIds = new Set<string>();

  for (const m of messages) {
    if (!m.threadRootId) {
      rootMessages.push(m);
      rootIds.add(m.id);
    }
  }

  for (const m of messages) {
    if (m.threadRootId) {
      if (!repliesByRootId[m.threadRootId]) {
        repliesByRootId[m.threadRootId] = [];
      }
      repliesByRootId[m.threadRootId].push(m);
      // Orphan replies (whose root wasn't loaded) still stay visible as root items
      if (!rootIds.has(m.threadRootId)) {
        rootMessages.push(m);
        rootIds.add(m.id);
      }
    }
  }

  const threadSummariesByRootId: Record<string, GroupThreadSummary> = {};
  for (const [rootId, replies] of Object.entries(repliesByRootId)) {
    const sorted = [...replies].sort((a, b) => a.createdAt - b.createdAt);
    repliesByRootId[rootId] = sorted;
    const seen = new Set<string>();
    const responderIds: string[] = [];
    for (const r of sorted) {
      const key = `${r.senderType}:${r.senderId}`;
      if (!seen.has(key)) {
        seen.add(key);
        responderIds.push(r.senderType === 'bot' ? r.senderId : 'user');
      }
    }
    const latest = sorted[sorted.length - 1];
    const cleanExcerpt = latest.contentText.replace(/\s+/g, ' ').trim();
    threadSummariesByRootId[rootId] = {
      rootId,
      replyCount: sorted.length,
      responderIds: responderIds.slice(-3),
      latestReplyAt: latest.createdAt,
      latestExcerpt: cleanExcerpt.length > 90 ? `${cleanExcerpt.slice(0, 87)}...` : cleanExcerpt,
    };
  }

  return {
    rootMessages,
    repliesByRootId,
    threadSummariesByRootId,
  };
}

export function filterGroupMessages(
  rootMessages: BotGroupMessage[],
  opts: {
    query: string;
    senderId: string | null;
    threadedOnly: boolean;
    repliesByRootId: Record<string, BotGroupMessage[]>;
  },
): BotGroupMessage[] {
  const q = opts.query.trim().toLowerCase();
  return rootMessages.filter((msg) => {
    const replies = opts.repliesByRootId[msg.id] ?? [];
    if (opts.threadedOnly && replies.length === 0) return false;
    if (opts.senderId && opts.senderId !== 'all') {
      const msgMatchesSender =
        opts.senderId === 'user'
          ? msg.senderType === 'user'
          : msg.senderType === 'bot' && msg.senderId === opts.senderId;
      const replyMatchesSender = replies.some((r) =>
        opts.senderId === 'user'
          ? r.senderType === 'user'
          : r.senderType === 'bot' && r.senderId === opts.senderId,
      );
      if (!msgMatchesSender && !replyMatchesSender) return false;
    }
    if (q) {
      const inRoot = msg.contentText.toLowerCase().includes(q);
      const inReplies = replies.some((r) => r.contentText.toLowerCase().includes(q));
      if (!inRoot && !inReplies) return false;
    }
    return true;
  });
}
