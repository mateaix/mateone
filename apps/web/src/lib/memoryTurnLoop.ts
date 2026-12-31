import type { HybridRetrieveHit, HybridRetrieveInput } from './localMemoryStore';

export const DEFAULT_TURN_MEMORY_BUDGET_BYTES = 4096;
export const DEFAULT_TURN_MEMORY_LIMIT = 8;
export const MAX_TURN_FEEDBACK_IDS = 6;

export function buildMemoryRetrieveInput(query: string): HybridRetrieveInput {
  return {
    query,
    budgetBytes: DEFAULT_TURN_MEMORY_BUDGET_BYTES,
    limit: DEFAULT_TURN_MEMORY_LIMIT,
  };
}

/**
 * Keeps global, user, and entity memories (SSH/DB/etc.) while preventing
 * unrelated project-scoped memories from leaking across workspaces.
 */
export function selectScopedMemoryHits(
  hits: HybridRetrieveHit[],
  effectiveCwd: string,
): HybridRetrieveHit[] {
  const cwd = effectiveCwd.trim();
  const hasCwd = Boolean(cwd && cwd !== '.');
  return hits.filter((hit) => {
    const scope = hit.entry.scope;
    const scopeId = hit.entry.scopeId?.trim();
    if (scope === 'project' && scopeId && hasCwd && scopeId !== cwd) {
      return false;
    }
    return true;
  });
}

export function extractInjectedMemoryIds(
  hits: HybridRetrieveHit[],
  max = MAX_TURN_FEEDBACK_IDS,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const hit of hits) {
    if (hit.tier === 'dropped') continue;
    const id = hit.entry.id?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

export function formatScopedMemoryMarkdown(
  hits: HybridRetrieveHit[],
  fallbackMarkdown?: string,
): string {
  const packed = hits.filter((h) => h.tier !== 'dropped');
  if (packed.length === 0) {
    return fallbackMarkdown?.trim() ?? '';
  }
  if (packed.length === hits.length && fallbackMarkdown?.trim()) {
    return fallbackMarkdown.trim();
  }
  return packed
    .map((h) => {
      const summary = (h.snippet || h.entry.summary || '').trim();
      return `- [[${h.entry.id}]] **${h.entry.title}**${summary ? ` — ${summary}` : ''}`;
    })
    .join('\n');
}

export async function recordTurnMemoryFeedback(
  memoryIds: string[],
  recordFn: (id: string, outcome: 'helped') => Promise<unknown>,
): Promise<number> {
  if (!memoryIds || memoryIds.length === 0) return 0;
  const unique = [...new Set(memoryIds.map((id) => id.trim()).filter(Boolean))];
  if (unique.length === 0) return 0;
  const results = await Promise.allSettled(unique.map((id) => recordFn(id, 'helped')));
  return results.filter((r) => r.status === 'fulfilled').length;
}
