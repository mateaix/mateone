import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addLearningReceipt,
  extractLearningCandidate,
  findCompanionIdForDmSession,
  getGroupMessageReactions,
  listCompanionDmThreads,
  listLearningReceipts,
  parseGroupMessageMeta,
  parseLayeredMentions,
  removeCompanionDmThread,
  removeLearningReceipt,
  saveCompanionDmThread,
  toggleGroupMessageReaction,
} from '../features/bots/companionUxStore';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

describe('companionUxStore (Batch 1)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('persists, sorts, deduplicates, and removes DM sub-threads per companion', () => {
    saveCompanionDmThread({
      id: 't1',
      botId: 'bot_1',
      sessionId: 'sess_1',
      title: 'DLP Review',
      createdAtMs: 100,
      updatedAtMs: 100,
    });
    saveCompanionDmThread({
      id: 't2',
      botId: 'bot_1',
      sessionId: 'sess_2',
      title: 'P2 Offload',
      createdAtMs: 200,
      updatedAtMs: 200,
    });
    expect(listCompanionDmThreads('bot_1').map((t) => t.title)).toEqual(['P2 Offload', 'DLP Review']);
    expect(findCompanionIdForDmSession('sess_1')).toBe('bot_1');
    expect(findCompanionIdForDmSession('sess_unknown')).toBeNull();
    removeCompanionDmThread('bot_1', 't2');
    expect(listCompanionDmThreads('bot_1').map((t) => t.id)).toEqual(['t1']);
  });

  it('tracks learning receipts and extracts clean takeaway candidates', () => {
    const candidate = extractLearningCandidate('```rust\nfn main() {}\n```\n## Summary\n- Always keep Rust data plane zero-Java.');
    expect(candidate).toBe('Always keep Rust data plane zero-Java.');

    addLearningReceipt({
      id: 'r1',
      botId: 'bot_1',
      messageId: 'm1',
      memoryId: 'mem_1',
      category: 'preferences',
      summary: candidate,
      content: candidate,
      createdAtMs: 1000,
    });
    expect(listLearningReceipts('bot_1')).toHaveLength(1);
    removeLearningReceipt('bot_1', 'r1');
    expect(listLearningReceipts('bot_1')).toHaveLength(0);
  });

  it('toggles group reactions and preserves responder roster', () => {
    const r1 = toggleGroupMessageReaction('grp_1', 'msg_1', '👍', '我');
    expect(r1['👍']).toEqual(['我']);
    const r2 = toggleGroupMessageReaction('grp_1', 'msg_1', '👍', '架构顾问');
    expect(r2['👍']).toEqual(['我', '架构顾问']);
    const r3 = toggleGroupMessageReaction('grp_1', 'msg_1', '👍', '我');
    expect(r3['👍']).toEqual(['架构顾问']);
    expect(getGroupMessageReactions('grp_1', 'msg_1')).toEqual({ '👍': ['架构顾问'] });
  });

  it('parses layered mentions with self > all > bot priority', () => {
    const segs = parseLayeredMentions('Hi @all and @我, please ask @架构顾问 to review.', ['架构顾问']);
    expect(segs.filter((s) => s.kind === 'all').map((s) => s.text)).toEqual(['@all']);
    expect(segs.filter((s) => s.kind === 'self').map((s) => s.text)).toEqual(['@我']);
    expect(segs.filter((s) => s.kind === 'bot').map((s) => s.text)).toEqual(['@架构顾问']);
  });

  it('parses group metadata including quote and execution trace metrics', () => {
    const meta = parseGroupMessageMeta(
      JSON.stringify({
        engine: 'local-ollama/gemma4',
        inputTokens: 120,
        outputTokens: 45,
        durationMs: 1450,
        promptPreview: 'Summarize diff',
        quote: {
          messageId: 'm0',
          senderName: '架构顾问',
          senderId: 'bot_arch',
          senderType: 'bot',
          excerpt: 'Use dual-plane isolation',
        },
      }),
    );
    expect(meta.engine).toBe('local-ollama/gemma4');
    expect(meta.durationMs).toBe(1450);
    expect(meta.quote?.senderName).toBe('架构顾问');
    expect(parseGroupMessageMeta('invalid-json')).toEqual({});
  });
});
