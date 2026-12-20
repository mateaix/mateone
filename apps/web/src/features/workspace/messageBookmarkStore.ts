export interface MessageBookmarkEntry {
  messageId: string;
  role: 'user' | 'assistant';
  excerpt: string;
  createdAt: number;
  pinnedAt: number;
}

export const MESSAGE_BOOKMARKS_STORAGE_KEY = 'mateone.messageBookmarks.v1';
export const MESSAGE_BOOKMARKS_UPDATED_EVENT = 'mateone:message-bookmarks-updated';
const MAX_BOOKMARKS_PER_SESSION = 20;

function readAllBuckets(): Record<string, MessageBookmarkEntry[]> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(MESSAGE_BOOKMARKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, MessageBookmarkEntry[]> = {};
    for (const [sid, list] of Object.entries(parsed)) {
      if (!Array.isArray(list)) continue;
      out[sid] = list.filter(
        (item): item is MessageBookmarkEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as MessageBookmarkEntry).messageId === 'string',
      );
    }
    return out;
  } catch {
    return {};
  }
}

function writeAllBuckets(map: Record<string, MessageBookmarkEntry[]>, sessionId: string): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(MESSAGE_BOOKMARKS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore storage quota errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(MESSAGE_BOOKMARKS_UPDATED_EVENT, { detail: { sessionId } }),
    );
  }
}

export function listMessageBookmarks(sessionId: string | null | undefined): MessageBookmarkEntry[] {
  if (!sessionId) return [];
  const all = readAllBuckets();
  const list = all[sessionId] ?? [];
  return [...list].sort((a, b) => b.pinnedAt - a.pinnedAt);
}

export function isMessageBookmarked(
  sessionId: string | null | undefined,
  messageId: string,
): boolean {
  if (!sessionId || !messageId) return false;
  return listMessageBookmarks(sessionId).some((item) => item.messageId === messageId);
}

export function toggleMessageBookmark(
  sessionId: string | null | undefined,
  entry: Omit<MessageBookmarkEntry, 'pinnedAt'>,
): MessageBookmarkEntry[] {
  if (!sessionId || !entry.messageId) return [];
  const all = readAllBuckets();
  const existing = all[sessionId] ?? [];
  const exists = existing.some((item) => item.messageId === entry.messageId);
  const cleanExcerpt = entry.excerpt.replace(/\s+/g, ' ').trim().slice(0, 120);
  const next = exists
    ? existing.filter((item) => item.messageId !== entry.messageId)
    : [
        { ...entry, excerpt: cleanExcerpt, pinnedAt: Date.now() },
        ...existing,
      ].slice(0, MAX_BOOKMARKS_PER_SESSION);
  if (next.length === 0) {
    delete all[sessionId];
  } else {
    all[sessionId] = next;
  }
  writeAllBuckets(all, sessionId);
  return next;
}

export function removeMessageBookmark(
  sessionId: string | null | undefined,
  messageId: string,
): MessageBookmarkEntry[] {
  if (!sessionId || !messageId) return [];
  const all = readAllBuckets();
  const existing = all[sessionId] ?? [];
  const next = existing.filter((item) => item.messageId !== messageId);
  if (next.length === 0) {
    delete all[sessionId];
  } else {
    all[sessionId] = next;
  }
  writeAllBuckets(all, sessionId);
  return next;
}
