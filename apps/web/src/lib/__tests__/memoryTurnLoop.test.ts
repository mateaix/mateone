import { describe, expect, it, vi } from 'vitest';
import type { HybridRetrieveHit } from '../localMemoryStore';
import {
  buildMemoryRetrieveInput,
  extractInjectedMemoryIds,
  formatScopedMemoryMarkdown,
  recordTurnMemoryFeedback,
  selectScopedMemoryHits,
} from '../memoryTurnLoop';

function makeHit(
  id: string,
  overrides: Partial<HybridRetrieveHit['entry']> & { tier?: HybridRetrieveHit['tier']; snippet?: string } = {},
): HybridRetrieveHit {
  return {
    entry: {
      id,
      accountId: 'local-offline',
      scope: overrides.scope ?? 'global',
      scopeId: overrides.scopeId ?? null,
      category: overrides.category ?? 'note',
      title: overrides.title ?? `Title ${id}`,
      summary: overrides.summary ?? `Summary ${id}`,
      content: overrides.content ?? `Content ${id}`,
      tags: overrides.tags ?? [],
      tagsJson: JSON.stringify(overrides.tags ?? []),
      sourceSessionId: null,
      importance: overrides.importance ?? 5,
      pinned: overrides.pinned ?? false,
      accessCount: 0,
      lastAccessedAt: null,
      createdAt: 0,
      updatedAt: 0,
    },
    bm25Score: 0.7,
    semanticScore: 0.5,
    pprScore: 0,
    actrActivation: 0.7,
    betaUtility: 0.6,
    totalScore: 0.65,
    tier: overrides.tier ?? 'L1',
    estimatedBytes: 120,
    snippet: overrides.snippet ?? `Snippet ${id}`,
  };
}

describe('memoryTurnLoop', () => {
  it('builds unrestricted retrieve input so global/SSH/DB memories are not excluded', () => {
    const input = buildMemoryRetrieveInput('check nginx 502');
    expect(input).toEqual({
      query: 'check nginx 502',
      budgetBytes: 4096,
      limit: 8,
    });
    expect(input.scope).toBeUndefined();
    expect(input.scopeId).toBeUndefined();
  });

  it('filters out unrelated project-scoped memories while keeping global/user/current project', () => {
    const hits = [
      makeHit('m_global', { scope: 'global' }),
      makeHit('m_user', { scope: 'user' }),
      makeHit('m_same', { scope: 'project', scopeId: '/repo/a' }),
      makeHit('m_other', { scope: 'project', scopeId: '/repo/b' }),
    ];
    expect(selectScopedMemoryHits(hits, '/repo/a').map((h) => h.entry.id)).toEqual([
      'm_global',
      'm_user',
      'm_same',
    ]);
  });

  it('extracts deduped non-dropped IDs and formats filtered markdown', () => {
    const hits = [
      makeHit('m1', { tier: 'L1' }),
      makeHit('m1', { tier: 'L0' }),
      makeHit('m_drop', { tier: 'dropped' }),
      makeHit('m2', { tier: 'L0', title: 'PG Main', snippet: 'max_connections=200' }),
    ];
    expect(extractInjectedMemoryIds(hits)).toEqual(['m1', 'm2']);
    expect(formatScopedMemoryMarkdown(hits)).toContain('[[m2]] **PG Main** — max_connections=200');
  });

  it('records helped feedback via allSettled without throwing on partial failure', async () => {
    const fn = vi.fn(async (id: string) => {
      if (id === 'm_bad') throw new Error('boom');
      return { id };
    });
    const okCount = await recordTurnMemoryFeedback(['m1', 'm_bad', 'm1', 'm2'], fn);
    expect(fn).toHaveBeenCalledTimes(3);
    expect(fn).toHaveBeenCalledWith('m1', 'helped');
    expect(okCount).toBe(2);
  });
});
