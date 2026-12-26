export type RunHistoryFilter = 'all' | 'actionable' | 'failed';

export interface RunLike {
  id: string;
  status: string;
  startedAt: number;
  finishedAt: number | null;
}

export type FoldedRunEntry<T extends RunLike> =
  | { kind: 'run'; key: string; run: T }
  | { kind: 'skipped-group'; key: string; runs: T[] };

const READ_RUN_IDS_KEY = 'mateone.scheduler.readRunIds.v1';
const MAX_READ_RUN_IDS = 500;

export function isFailureRunStatus(status: string): boolean {
  const s = status.toLowerCase();
  return s === 'failed' || s === 'error' || s === 'aborted' || s === 'interrupted';
}

export function isSkippedRunStatus(status: string): boolean {
  const s = status.toLowerCase();
  return (
    s === 'skipped' ||
    s === 'skipped_precheck' ||
    s === 'skipped_idle' ||
    s === 'hibernated' ||
    s === 'deferred'
  );
}

export function isActionableRunStatus(status: string): boolean {
  return !isSkippedRunStatus(status);
}

export function filterRunsByStatus<T extends RunLike>(
  runs: readonly T[],
  filter: RunHistoryFilter,
): T[] {
  if (filter === 'actionable') return runs.filter((r) => isActionableRunStatus(r.status));
  if (filter === 'failed') return runs.filter((r) => isFailureRunStatus(r.status));
  return [...runs];
}

export function foldConsecutiveSkippedRuns<T extends RunLike>(
  runs: readonly T[],
): FoldedRunEntry<T>[] {
  const out: FoldedRunEntry<T>[] = [];
  let i = 0;
  while (i < runs.length) {
    const cur = runs[i];
    if (isSkippedRunStatus(cur.status)) {
      const chunk: T[] = [cur];
      let j = i + 1;
      while (j < runs.length && isSkippedRunStatus(runs[j].status)) {
        chunk.push(runs[j]);
        j += 1;
      }
      if (chunk.length >= 2) {
        out.push({
          kind: 'skipped-group',
          key: `skipped:${chunk[0].id}:${chunk[chunk.length - 1].id}`,
          runs: chunk,
        });
      } else {
        out.push({ kind: 'run', key: cur.id, run: cur });
      }
      i = j;
      continue;
    }
    out.push({ kind: 'run', key: cur.id, run: cur });
    i += 1;
  }
  return out;
}

function writeReadRunIds(ids: readonly string[]): Set<string> {
  const unique = Array.from(new Set(ids)).slice(-MAX_READ_RUN_IDS);
  try {
    localStorage.setItem(READ_RUN_IDS_KEY, JSON.stringify(unique));
  } catch {
    // ignore storage errors
  }
  return new Set(unique);
}

export function loadReadRunIds(): Set<string> {
  try {
    const raw = localStorage.getItem(READ_RUN_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

export function markRunRead(runId: string): Set<string> {
  const current = Array.from(loadReadRunIds());
  if (current.includes(runId)) return new Set(current);
  current.push(runId);
  return writeReadRunIds(current);
}

export function markRunsRead(runIds: readonly string[]): Set<string> {
  if (runIds.length === 0) return loadReadRunIds();
  const current = Array.from(loadReadRunIds());
  const set = new Set(current);
  for (const id of runIds) {
    if (!set.has(id)) {
      set.add(id);
      current.push(id);
    }
  }
  return writeReadRunIds(current);
}

export function isRunUnread(run: RunLike, readIds: ReadonlySet<string>): boolean {
  if (!isActionableRunStatus(run.status)) return false;
  if (run.status.toLowerCase() === 'running') return false;
  return !readIds.has(run.id);
}
