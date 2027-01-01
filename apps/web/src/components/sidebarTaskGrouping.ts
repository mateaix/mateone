export function readPinnedSessionIds(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem('mateone.pinnedSessions');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function writePinnedSessionIds(ids: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem('mateone.pinnedSessions', JSON.stringify(ids));
  } catch {
    // ignore storage limits
  }
}

export function readSidebarDensity(): 'compact' | 'detailed' {
  if (typeof localStorage === 'undefined') return 'compact';
  try {
    return localStorage.getItem('mateone.sidebarDensity') === 'detailed' ? 'detailed' : 'compact';
  } catch {
    return 'compact';
  }
}

export function formatSidebarRelativeTime(
  timestampMs: number,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  if (!timestampMs || timestampMs <= 0) return t('time.justNow');
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return t('time.justNow');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t('time.minutesAgo', { count: diffMin });
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return t('time.hoursAgo', { count: diffHours });
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return t('time.daysAgo', { count: diffDays });
  const diffMonths = Math.floor(diffDays / 30);
  return t('time.monthsAgo', { count: diffMonths });
}

export const SIDEBAR_GROUP_PROJECT_KEY = 'mateone.sidebar.groupByProject';
export const SIDEBAR_COLLAPSED_PROJECTS_KEY = 'mateone.sidebar.collapsedProjects';
export const DEFAULT_PROJECT_GROUP_KEY = '__default__';

export function readGroupByProject(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(SIDEBAR_GROUP_PROJECT_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeGroupByProject(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SIDEBAR_GROUP_PROJECT_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function readCollapsedProjects(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SIDEBAR_COLLAPSED_PROJECTS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
  } catch {
    return [];
  }
}

export function writeCollapsedProjects(keys: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_PROJECTS_KEY, JSON.stringify(keys.slice(0, 64)));
  } catch {
    // ignore storage errors
  }
}

/**
 * Anchors the activity timestamp of concurrently streaming sessions on their first
 * observed streaming tick so live progress updates never repeatedly jump sidebar rows.
 */
export function reconcileRunningActivityAnchors(
  previous: ReadonlyMap<string, number>,
  streamingIds: ReadonlySet<string>,
  updatedAtBySession: ReadonlyMap<string, number>,
  now: number = Date.now(),
): Map<string, number> {
  const next = new Map<string, number>();
  for (const sid of streamingIds) {
    const existing = previous.get(sid);
    if (existing !== undefined) {
      next.set(sid, existing);
    } else {
      next.set(sid, updatedAtBySession.get(sid) || now);
    }
  }
  return next;
}

export function effectiveSidebarSortTimestamp(
  sessionId: string,
  updatedAt: number,
  runningAnchors: ReadonlyMap<string, number>,
): number {
  return runningAnchors.get(sessionId) ?? (updatedAt || 0);
}

export function extractProjectGroupKey(workingDir: string | null | undefined): string {
  const raw = (workingDir ?? '').trim().replace(/\/+$/, '');
  if (!raw || raw === '.') return DEFAULT_PROJECT_GROUP_KEY;
  return raw;
}

export function formatProjectGroupLabel(groupKey: string, defaultLabel: string): string {
  if (groupKey === DEFAULT_PROJECT_GROUP_KEY) return defaultLabel;
  const segments = groupKey.split(/[/\\]/).filter(Boolean);
  return segments[segments.length - 1] || groupKey;
}

export interface SidebarProjectBucket<T> {
  key: string;
  label: string;
  items: T[];
  latestAt: number;
}

export function groupSessionsByProject<
  T extends { session: { id: string; workingDir: string | null; updatedAt: number } },
>(
  items: T[],
  runningAnchors: ReadonlyMap<string, number>,
  defaultLabel: string,
): SidebarProjectBucket<T>[] {
  if (items.length === 0) return [];
  const buckets = new Map<string, SidebarProjectBucket<T>>();
  for (const item of items) {
    const key = extractProjectGroupKey(item.session.workingDir);
    const ts = effectiveSidebarSortTimestamp(item.session.id, item.session.updatedAt, runningAnchors);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        label: formatProjectGroupLabel(key, defaultLabel),
        items: [],
        latestAt: ts,
      };
      buckets.set(key, bucket);
    }
    bucket.items.push(item);
    if (ts > bucket.latestAt) bucket.latestAt = ts;
  }
  return Array.from(buckets.values())
    .filter((b) => b.items.length > 0)
    .sort((a, b) => b.latestAt - a.latestAt);
}

export function computeVisibleUnreadIds<
  T extends { session: { id: string; status?: string } },
>(
  grouped: { inbox: T[]; working: T[]; snoozed: T[]; archived: T[] },
  unreadMap: Record<string, { reason?: string } | undefined>,
  taskFilter: string,
): string[] {
  const candidates =
    taskFilter === 'archived'
      ? grouped.archived
      : [
          ...grouped.inbox,
          ...grouped.working,
          ...grouped.snoozed,
          ...grouped.archived.filter((item) => {
            const reason = unreadMap[item.session.id]?.reason;
            return reason === 'awaiting' || reason === 'error';
          }),
        ];
  return candidates
    .map((item) => item.session.id)
    .filter((id) => Boolean(unreadMap[id]));
}

export const DEFAULT_RESTORE_ARCHIVE_GRACE_MS = 24 * 60 * 60 * 1000;

export function canAutoArchiveSession(params: {
  sessionId: string;
  status?: string;
  pinnedIds: ReadonlySet<string>;
  activeStreamingIds: ReadonlySet<string>;
  recentlyRestoredAtMs?: number | null;
  nowMs?: number;
  restoreGraceMs?: number;
}): boolean {
  const {
    sessionId,
    status,
    pinnedIds,
    activeStreamingIds,
    recentlyRestoredAtMs,
    nowMs = Date.now(),
    restoreGraceMs = DEFAULT_RESTORE_ARCHIVE_GRACE_MS,
  } = params;
  if (!sessionId || status === 'archived') return false;
  if (pinnedIds.has(sessionId)) return false;
  if (activeStreamingIds.has(sessionId)) return false;
  if (
    typeof recentlyRestoredAtMs === 'number' &&
    recentlyRestoredAtMs > 0 &&
    nowMs - recentlyRestoredAtMs < restoreGraceMs
  ) {
    return false;
  }
  return true;
}
