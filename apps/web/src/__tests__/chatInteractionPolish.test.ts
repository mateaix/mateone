import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DELIVERY_PREFS,
  readComposerDeliveryPrefs,
  resolveComposerEnterAction,
  saveComposerDeliveryPrefs,
} from '../features/workspace/composerDeliveryPrefs';
import { stripMarkdownForSpeech } from '../features/workspace/useMessageReadAloud';
import {
  isMessageBookmarked,
  listMessageBookmarks,
  removeMessageBookmark,
  toggleMessageBookmark,
} from '../features/workspace/messageBookmarkStore';
import {
  buildCompactedContextDigest,
  clearSessionCompaction,
  estimateSessionContextUsage,
  getSessionCompaction,
  saveSessionCompaction,
} from '../features/workspace/contextCompaction';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => { store.delete(key); },
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
  };
}

describe('Round 1: Chat interaction polish', () => {
  beforeEach(() => {
    const ls = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
    localStorage.clear();
  });

  it('persists delivery preferences and resolves Enter / Mod+Enter actions', () => {
    expect(readComposerDeliveryPrefs()).toEqual(DEFAULT_DELIVERY_PREFS);

    expect(
      resolveComposerEnterAction({
        key: 'Enter',
        shiftKey: false,
        metaKey: false,
        ctrlKey: false,
        streaming: false,
        hasPayload: true,
        prefs: { sendKeyMode: 'enter', streamingFollowUpMode: 'queue' },
      }),
    ).toBe('send');

    expect(
      resolveComposerEnterAction({
        key: 'Enter',
        shiftKey: false,
        metaKey: false,
        ctrlKey: false,
        streaming: true,
        hasPayload: true,
        prefs: { sendKeyMode: 'enter', streamingFollowUpMode: 'queue' },
      }),
    ).toBe('queue');

    expect(
      resolveComposerEnterAction({
        key: 'Enter',
        shiftKey: false,
        metaKey: true,
        ctrlKey: false,
        streaming: true,
        hasPayload: true,
        prefs: { sendKeyMode: 'enter', streamingFollowUpMode: 'queue' },
      }),
    ).toBe('steer');

    const updated = saveComposerDeliveryPrefs({
      sendKeyMode: 'mod-enter',
      streamingFollowUpMode: 'steer',
    });
    expect(updated.sendKeyMode).toBe('mod-enter');
    expect(readComposerDeliveryPrefs().streamingFollowUpMode).toBe('steer');

    expect(
      resolveComposerEnterAction({
        key: 'Enter',
        shiftKey: false,
        metaKey: false,
        ctrlKey: false,
        streaming: false,
        hasPayload: true,
        prefs: updated,
      }),
    ).toBe('none');

    expect(
      resolveComposerEnterAction({
        key: 'Enter',
        shiftKey: false,
        metaKey: false,
        ctrlKey: true,
        streaming: true,
        hasPayload: true,
        prefs: updated,
      }),
    ).toBe('steer');
  });

  it('strips markdown formatting and think blocks for read-aloud TTS', () => {
    const raw =
      '<think>internal reasoning</think>\n## Summary\nCheck `src/app.ts` and [Docs](https://example.com).\n```ts\nconst x = 1;\n```\n- **Done** item';
    const clean = stripMarkdownForSpeech(raw);
    expect(clean).not.toContain('internal reasoning');
    expect(clean).not.toContain('const x = 1');
    expect(clean).toContain('Summary');
    expect(clean).toContain('src/app.ts');
    expect(clean).toContain('Docs');
    expect(clean).toContain('Done item');
  });

  it('toggles, lists, and removes per-session message bookmarks', () => {
    toggleMessageBookmark('s1', {
      messageId: 'm1',
      role: 'assistant',
      excerpt: 'Key architectural decision on retry backoff',
      createdAt: 1000,
    });
    expect(isMessageBookmarked('s1', 'm1')).toBe(true);
    expect(isMessageBookmarked('s2', 'm1')).toBe(false);
    expect(listMessageBookmarks('s1')).toHaveLength(1);

    removeMessageBookmark('s1', 'm1');
    expect(isMessageBookmarked('s1', 'm1')).toBe(false);
    expect(listMessageBookmarks('s1')).toHaveLength(0);
  });

  it('estimates context window usage and persists structured compaction digest', () => {
    const msgs = [
      { role: 'user' as const, contentText: 'Review apps/web/src/App.tsx for routing bugs' },
      {
        role: 'assistant' as const,
        contentText: '## Root Cause\nFound race condition in apps/web/src/lib/router.ts.',
      },
    ];
    const usage = estimateSessionContextUsage(msgs, 1000);
    expect(usage.messageCount).toBe(2);
    expect(usage.estimatedTokens).toBeGreaterThan(0);

    const digest = buildCompactedContextDigest(msgs, 'keep router fix details');
    expect(digest).toContain('keep router fix details');
    expect(digest).toContain('Root Cause');
    expect(digest).toContain('apps/web/src/lib/router.ts');

    saveSessionCompaction('s1', {
      sessionId: 's1',
      afterMessageId: 'm2',
      messageCount: 2,
      estimatedTokensBefore: usage.estimatedTokens,
      focusInstruction: 'keep router fix details',
      digest,
      compactedAtMs: Date.now(),
    });
    expect(getSessionCompaction('s1')?.digest).toBe(digest);
    clearSessionCompaction('s1');
    expect(getSessionCompaction('s1')).toBeNull();
  });
});
