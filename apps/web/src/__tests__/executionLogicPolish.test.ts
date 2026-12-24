import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseGroupMessageMeta } from '../features/bots/companionUxStore';
import {
  clearSessionQueueBucket,
  migrateSessionQueueBucket,
  readSessionQueueBucket,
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
});
