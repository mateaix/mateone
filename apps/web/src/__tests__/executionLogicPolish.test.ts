import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseGroupMessageMeta } from '../features/bots/companionUxStore';
import {
  clearSessionQueueBucket,
  migrateSessionQueueBucket,
  normalizeEditedQueuedText,
  planQueuedTurnEdit,
  readSessionQueueBucket,
  requeueFailedTurn,
  writeSessionQueueBucket,
} from '../features/workspace/useTurnQueue';
import { parseUsageBadge } from '../features/workspace/workspaceTypes';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
  };
}

describe('executionLogicPolish', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('migrates queued turns and held flag from __new__ to the created session id', () => {
    writeSessionQueueBucket(null, {
      entries: [
        {
          id: 'q1',
          text: 'Follow-up after turn 1',
          chips: [],
          quotedText: null,
          createdAt: 1000,
        },
      ],
      held: true,
    });

    migrateSessionQueueBucket(null, 'loc_created_1');

    const oldBucket = readSessionQueueBucket(null);
    expect(oldBucket.entries).toEqual([]);
    expect(oldBucket.held).toBe(false);

    const newBucket = readSessionQueueBucket('loc_created_1');
    expect(newBucket.entries.map((e) => e.id)).toEqual(['q1']);
    expect(newBucket.held).toBe(true);

    clearSessionQueueBucket('loc_created_1');
  });

  it('preserves quote-only queued entries across storage serialization', () => {
    writeSessionQueueBucket('sess_quote', {
      entries: [
        {
          id: 'q_quote',
          text: '',
          chips: [],
          quotedText: 'Selected architecture constraint',
          createdAt: 2000,
        },
      ],
      held: false,
    });

    const restored = readSessionQueueBucket('sess_quote');
    expect(restored.entries).toHaveLength(1);
    expect(restored.entries[0]?.quotedText).toBe('Selected architecture constraint');
  });

  it('parses stopped flag in usage badges and group message metadata', () => {
    const usage = parseUsageBadge(
      JSON.stringify({ live: true, engine: 'local-cli/codex', model: 'o3', stopped: true }),
    );
    expect(usage?.stopped).toBe(true);

    const normalUsage = parseUsageBadge(JSON.stringify({ live: true, engine: 'local-cli/codex' }));
    expect(normalUsage?.stopped).toBeUndefined();

    const groupMeta = parseGroupMessageMeta(
      JSON.stringify({ engine: 'local-cli/codex', durationMs: 2400, stopped: true, toolCount: 3 }),
    );
    expect(groupMeta.stopped).toBe(true);
    expect(groupMeta.toolCount).toBe(3);

    const plainGroupMeta = parseGroupMessageMeta(JSON.stringify({ engine: 'local-cli/codex', toolCount: 0 }));
    expect(plainGroupMeta.stopped).toBeUndefined();
    expect(plainGroupMeta.toolCount).toBeUndefined();
  });

  it('requeues failed turns at the front without duplicating and caps list size', () => {
    const mk = (id: string) => ({
      id,
      text: `msg-${id}`,
      chips: [],
      quotedText: null,
      createdAt: 1000,
    });
    const q = [mk('q2'), mk('q3')];
    expect(requeueFailedTurn(q, mk('q1')).map((e) => e.id)).toEqual(['q1', 'q2', 'q3']);
    // Deduplicates existing id and moves it to front
    expect(requeueFailedTurn(q, mk('q3')).map((e) => e.id)).toEqual(['q3', 'q2']);
    // Caps at MAX_ENTRIES_PER_SESSION (8)
    const full = Array.from({ length: 8 }, (_, i) => mk(`e${i}`));
    const capped = requeueFailedTurn(full, mk('retry'));
    expect(capped).toHaveLength(8);
    expect(capped[0].id).toBe('retry');
  });

  it('normalizes uniform indentation once and stashes existing draft when editing a queued turn', () => {
    expect(normalizeEditedQueuedText('    - item 1\n      - nested\n    - item 2  ')).toBe(
      '- item 1\n  - nested\n- item 2',
    );
    expect(normalizeEditedQueuedText('plain single line')).toBe('plain single line');

    const restored = {
      id: 'q_edit',
      text: '  Queued prompt',
      chips: [],
      quotedText: 'q-note',
      createdAt: 1000,
    };

    const withDraft = planQueuedTurnEdit({
      currentDraft: 'In-progress draft',
      currentChips: [],
      currentQuote: null,
      restored,
    });
    expect(withDraft.nextDraft).toBe('Queued prompt');
    expect(withDraft.nextQuote).toBe('q-note');
    expect(withDraft.stashCurrentEntry).toEqual({
      text: 'In-progress draft',
      chips: [],
      quotedText: null,
    });

    const emptyComposer = planQueuedTurnEdit({
      currentDraft: '   ',
      currentChips: [],
      currentQuote: null,
      restored,
    });
    expect(emptyComposer.stashCurrentEntry).toBeNull();
  });
});
