const UNREAD_STORAGE_KEY = 'mateone.sidebar.unread.v1';
const UNREAD_CHANNEL_NAME = 'mateone:sidebar-unread';
export const SIDEBAR_UNREAD_EVENT = 'mateone:sidebar-unread-changed';

export type SessionUnreadReason = 'completed' | 'awaiting' | 'error' | 'manual';

export interface SessionUnreadMeta {
  reason: SessionUnreadReason;
  updatedAt: number;
  summary?: string;
}

const VALID_REASONS = new Set<SessionUnreadReason>(['completed', 'awaiting', 'error', 'manual']);

function notifyUnreadChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SIDEBAR_UNREAD_EVENT));
  }
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(UNREAD_CHANNEL_NAME);
      ch.postMessage({ ts: Date.now() });
      ch.close();
    } catch {
      // ignore BroadcastChannel restrictions
    }
  }
}

function normalizeMeta(raw: unknown): SessionUnreadMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const reason =
    typeof obj.reason === 'string' && VALID_REASONS.has(obj.reason as SessionUnreadReason)
      ? (obj.reason as SessionUnreadReason)
      : 'completed';
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now();
  const summary =
    typeof obj.summary === 'string' && obj.summary.trim() ? obj.summary.trim().slice(0, 140) : undefined;
  return summary ? { reason, updatedAt, summary } : { reason, updatedAt };
}

export function readUnreadSessionMap(): Record<string, SessionUnreadMeta> {
  try {
    const raw = localStorage.getItem(UNREAD_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const out: Record<string, SessionUnreadMeta> = {};
      const now = Date.now();
      for (const id of parsed) {
        if (typeof id === 'string' && id.trim().length > 0) {
          out[id] = { reason: 'completed', updatedAt: now };
        }
      }
      return out;
    }
    if (parsed && typeof parsed === 'object') {
      const out: Record<string, SessionUnreadMeta> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (!k.trim()) continue;
        const meta = normalizeMeta(v);
        if (meta) out[k] = meta;
      }
      return out;
    }
    return {};
  } catch {
    return {};
  }
}

export function writeUnreadSessionMap(map: Record<string, SessionUnreadMeta>): void {
  try {
    localStorage.setItem(UNREAD_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
  notifyUnreadChanged();
}

export function readUnreadSessionIds(): string[] {
  return Object.keys(readUnreadSessionMap());
}

export function markSessionUnread(
  sessionId: string,
  reason: SessionUnreadReason = 'completed',
  summary?: string,
): Record<string, SessionUnreadMeta> {
  if (!sessionId.trim()) return readUnreadSessionMap();
  const cur = readUnreadSessionMap();
  const next: Record<string, SessionUnreadMeta> = {
    ...cur,
    [sessionId]: {
      reason,
      updatedAt: Date.now(),
      ...(summary && summary.trim() ? { summary: summary.trim().slice(0, 140) } : {}),
    },
  };
  writeUnreadSessionMap(next);
  return next;
}

export function clearSessionUnread(sessionId: string): Record<string, SessionUnreadMeta> {
  const cur = readUnreadSessionMap();
  if (!Object.prototype.hasOwnProperty.call(cur, sessionId)) return cur;
  const next = { ...cur };
  delete next[sessionId];
  writeUnreadSessionMap(next);
  return next;
}

export function clearAllSessionUnread(): Record<string, SessionUnreadMeta> {
  const cur = readUnreadSessionMap();
  if (Object.keys(cur).length === 0) return cur;
  writeUnreadSessionMap({});
  return {};
}

export function toggleSessionUnread(
  sessionId: string,
  reason: SessionUnreadReason = 'manual',
): Record<string, SessionUnreadMeta> {
  const cur = readUnreadSessionMap();
  const next = { ...cur };
  if (Object.prototype.hasOwnProperty.call(next, sessionId)) {
    delete next[sessionId];
  } else {
    next[sessionId] = { reason, updatedAt: Date.now() };
  }
  writeUnreadSessionMap(next);
  return next;
}

export function getHighestUnreadTone(
  map: Record<string, SessionUnreadMeta>,
  ids?: Iterable<string>,
): SessionUnreadReason {
  const keys = ids ? Array.from(ids) : Object.keys(map);
  let hasAwaiting = false;
  let hasCompleted = false;
  for (const id of keys) {
    const r = map[id]?.reason;
    if (r === 'error') return 'error';
    if (r === 'awaiting') hasAwaiting = true;
    else if (r === 'completed') hasCompleted = true;
  }
  if (hasAwaiting) return 'awaiting';
  if (hasCompleted) return 'completed';
  return 'manual';
}

export function shouldMarkSessionUnreadOnFinish(
  targetSessionId: string,
  activeSessionId: string | null,
): boolean {
  if (!targetSessionId) return false;
  if (targetSessionId !== activeSessionId) return true;
  if (typeof document !== 'undefined' && document.hidden) return true;
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/chat')) return true;
  return false;
}

export function subscribeUnreadChanges(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(SIDEBAR_UNREAD_EVENT, listener);
  window.addEventListener('storage', listener);
  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      ch = new BroadcastChannel(UNREAD_CHANNEL_NAME);
      ch.onmessage = () => listener();
    } catch {
      ch = null;
    }
  }
  return () => {
    window.removeEventListener(SIDEBAR_UNREAD_EVENT, listener);
    window.removeEventListener('storage', listener);
    ch?.close();
  };
}
