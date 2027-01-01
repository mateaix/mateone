import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shouldAcceptStreamChunk } from '../useStreamBuffer';
import {
  appendToolOutputDelta,
  clearDraftStorage,
  DRAFT_INDEX_KEY,
  MAX_STORED_DRAFTS,
  readDraftStorage,
  writeDraftStorage,
} from '../workspaceTypes';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    has: (k: string) => map.has(k),
  };
}

describe('streamAndDraftHygiene', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('accepts stream chunks only while actively streaming and not aborted', () => {
    expect(shouldAcceptStreamChunk(true, false)).toBe(true);
    expect(shouldAcceptStreamChunk(true, true)).toBe(false);
    expect(shouldAcceptStreamChunk(false, false)).toBe(false);
    expect(shouldAcceptStreamChunk(false, true)).toBe(false);
  });

  it('folds carriage-return progress frames in live tool output deltas', () => {
    const tools = [{ id: 't1', name: 'bash', status: 'running' as const, liveOutput: 'header\r\n' }];
    const updated = appendToolOutputDelta(tools, {
      toolCallId: 't1',
      delta: 'Progress 10%\rProgress 50%\rProgress 100%\nDone',
    });
    expect(updated[0].liveOutput).toBe('header\r\nProgress 100%\nDone');
  });

  it('evicts oldest drafts beyond MAX_STORED_DRAFTS while preserving new-session draft', () => {
    writeDraftStorage(null, 'keep-new-draft');
    for (let i = 0; i < MAX_STORED_DRAFTS + 5; i += 1) {
      writeDraftStorage(`sess_${i}`, `draft-${i}`);
    }
    expect(readDraftStorage(null)).toBe('keep-new-draft');
    // Oldest 5 should be evicted
    expect(readDraftStorage('sess_0')).toBe('');
    expect(readDraftStorage('sess_4')).toBe('');
    // Newest kept
    expect(readDraftStorage(`sess_${MAX_STORED_DRAFTS + 4}`)).toBe(`draft-${MAX_STORED_DRAFTS + 4}`);
    const idx = JSON.parse(localStorage.getItem(DRAFT_INDEX_KEY) ?? '[]') as string[];
    expect(idx).toHaveLength(MAX_STORED_DRAFTS);

    clearDraftStorage(`sess_${MAX_STORED_DRAFTS + 4}`);
    expect(readDraftStorage(`sess_${MAX_STORED_DRAFTS + 4}`)).toBe('');
  });
});
