import { apiRequest } from '../../lib/api';
import {
  buildBotUpsertPayload,
  normalizeBotProfile,
  type RawBotProfile,
} from './companionTypes';
import { findCompanionIdForDmSession, listCompanionDmThreads } from './companionUxStore';

export const COMPANION_HISTORY_KEY = 'mateone.companion.history.v1';
export const COMPANION_HISTORY_UPDATED_EVENT = 'mateone:companion-history-updated';
const MAX_HISTORY_PER_BOT = 60;

export interface CompanionHistoryEntry {
  sessionId: string;
  botId: string;
  title: string;
  updatedAtMs: number;
  kind: 'main' | 'topic' | 'chat';
}

export interface LiveSessionSummary {
  id?: string;
  title?: string | null;
  updatedAt?: number;
  createdAt?: number;
  session?: {
    id?: string;
    title?: string | null;
    updatedAt?: number;
    createdAt?: number;
  };
}

function unwrapSession(raw: LiveSessionSummary): {
  id: string;
  title?: string | null;
  updatedAt?: number;
  createdAt?: number;
} | null {
  const inner = raw?.session && typeof raw.session === 'object' ? raw.session : raw;
  const id = typeof inner?.id === 'string' && inner.id.trim() ? inner.id.trim() : '';
  if (!id) return null;
  return {
    id,
    title: inner.title,
    updatedAt: inner.updatedAt,
    createdAt: inner.createdAt,
  };
}

function readHistoryMap(): Record<string, CompanionHistoryEntry[]> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(COMPANION_HISTORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CompanionHistoryEntry[]>) : {};
  } catch {
    return {};
  }
}

function writeHistoryMap(map: Record<string, CompanionHistoryEntry[]>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(COMPANION_HISTORY_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors gracefully
  }
}

function emitHistoryUpdated(botId: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(COMPANION_HISTORY_UPDATED_EVENT, { detail: { botId } }));
}

export function listCompanionHistoryEntries(botId: string): CompanionHistoryEntry[] {
  const list = readHistoryMap()[botId];
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export function recordCompanionHistoryEntry(entry: CompanionHistoryEntry): CompanionHistoryEntry[] {
  if (!entry.botId || !entry.sessionId) return [];
  const map = readHistoryMap();
  const existing = Array.isArray(map[entry.botId]) ? map[entry.botId] : [];
  const prior = existing.find((item) => item.sessionId === entry.sessionId);
  const resolvedKind: CompanionHistoryEntry['kind'] =
    prior?.kind === 'main' || entry.kind === 'main'
      ? 'main'
      : prior?.kind === 'topic' || entry.kind === 'topic'
        ? 'topic'
        : 'chat';
  const merged: CompanionHistoryEntry = {
    sessionId: entry.sessionId,
    botId: entry.botId,
    title: entry.title.trim() || prior?.title || entry.sessionId,
    updatedAtMs: Math.max(entry.updatedAtMs, prior?.updatedAtMs ?? 0),
    kind: resolvedKind,
  };
  const next = [merged, ...existing.filter((item) => item.sessionId !== entry.sessionId)]
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, MAX_HISTORY_PER_BOT);
  map[entry.botId] = next;
  writeHistoryMap(map);
  emitHistoryUpdated(entry.botId);
  return next;
}

export function findCompanionIdBySessionHistory(sessionId: string | null | undefined): string | null {
  if (!sessionId) return null;
  const map = readHistoryMap();
  for (const [botId, entries] of Object.entries(map)) {
    if (Array.isArray(entries) && entries.some((entry) => entry.sessionId === sessionId)) {
      return botId;
    }
  }
  return null;
}

export function findCompanionForSession<
  T extends Pick<RawBotProfile, 'id' | 'avatarJson' | 'avatarEmoji' | 'defaultHarness' | 'name'>,
>(sessionId: string | null | undefined, bots: readonly T[]): T | null {
  if (!sessionId) return null;
  const dmOwnerId = findCompanionIdForDmSession(sessionId);
  if (dmOwnerId) {
    const match = bots.find((b) => b.id === dmOwnerId);
    if (match) return match;
  }
  const historyOwnerId = findCompanionIdBySessionHistory(sessionId);
  if (historyOwnerId) {
    const match = bots.find((b) => b.id === historyOwnerId);
    if (match) return match;
  }
  return (
    bots.find((b) => normalizeBotProfile(b as RawBotProfile).avatar.canonicalSessionId === sessionId) ??
    null
  );
}

export function isCompanionMainTabActive(params: {
  canonicalId: string | null;
  activeSessionId: string | null;
  isOnSubThread: boolean;
}): boolean {
  if (params.isOnSubThread) return false;
  if (params.activeSessionId) {
    return Boolean(params.canonicalId && params.activeSessionId === params.canonicalId);
  }
  return true;
}

export function resolveCompanionResumeSessionId(
  bot: Pick<RawBotProfile, 'id' | 'avatarJson' | 'avatarEmoji' | 'defaultHarness' | 'name'>,
): string | null {
  const norm = normalizeBotProfile(bot as RawBotProfile);
  if (norm.avatar.canonicalSessionId) {
    return norm.avatar.canonicalSessionId;
  }
  const history = listCompanionHistoryEntries(norm.id);
  if (history[0]?.sessionId) {
    return history[0].sessionId;
  }
  const threads = listCompanionDmThreads(norm.id);
  return threads[0]?.sessionId ?? null;
}

export async function bindCompanionTurnSession(params: {
  bot: RawBotProfile;
  sessionId: string;
  title: string;
}): Promise<void> {
  const norm = normalizeBotProfile(params.bot);
  const needsCanonicalBind = !norm.avatar.canonicalSessionId;
  recordCompanionHistoryEntry({
    sessionId: params.sessionId,
    botId: norm.id,
    title: params.title,
    updatedAtMs: Date.now(),
    kind: needsCanonicalBind || norm.avatar.canonicalSessionId === params.sessionId ? 'main' : 'chat',
  });

  if (!needsCanonicalBind) return;

  try {
    const payload = buildBotUpsertPayload({
      name: norm.name,
      rolePrompt: norm.rolePrompt,
      systemInstructions: norm.systemInstructions,
      defaultHarness: norm.defaultHarness,
      defaultModel: norm.defaultModel,
      emoji: norm.avatar.emoji,
      color: norm.avatar.color,
      status: norm.avatar.status,
      canonicalSessionId: params.sessionId,
      linkedWorkspace: norm.avatar.linkedWorkspace,
      starterPrompts: norm.avatar.starterPrompts,
      skills: norm.skills,
      permissionPolicy: norm.capabilities.permissionPolicy,
      memoryEnabled: norm.capabilities.memoryEnabled,
      fallbackModels: norm.capabilities.fallbackModels ?? [],
      allowedTools: norm.capabilities.allowedTools ?? ['shell', 'files', 'git', 'search'],
      allowedMcpServers: norm.capabilities.allowedMcpServers ?? [],
      inputHandoffEnabled: norm.capabilities.inputHandoffEnabled !== false,
      pinned: norm.avatar.pinned,
      hidden: norm.avatar.hidden,
      mainHostLabel: norm.avatar.mainHostLabel,
      isCloud: norm.isCloud,
    });
    await apiRequest(`/api/v1/bots/${encodeURIComponent(norm.id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('mateone:bots-updated'));
    }
  } catch {
    // Non-blocking: local history entry already captured the sessionId.
  }
}

function normalizeTsMs(value: number | undefined): number {
  if (!value || !Number.isFinite(value)) return 0;
  return value < 1e12 ? value * 1000 : value;
}

export function mergeCompanionHistoryWithSessions(params: {
  bot: RawBotProfile;
  liveSessions: readonly LiveSessionSummary[];
}): CompanionHistoryEntry[] {
  const norm = normalizeBotProfile(params.bot);
  const unwrapped = params.liveSessions
    .map(unwrapSession)
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const liveMap = new Map<string, NonNullable<ReturnType<typeof unwrapSession>>>();
  for (const s of unwrapped) {
    liveMap.set(s.id, s);
  }
  const hasLiveCatalog = liveMap.size > 0;
  const bySession = new Map<string, CompanionHistoryEntry>();

  const upsert = (entry: CompanionHistoryEntry) => {
    if (!entry.sessionId) return;
    if (hasLiveCatalog && !liveMap.has(entry.sessionId)) return;
    const live = liveMap.get(entry.sessionId);
    const liveTitle = live?.title?.trim();
    const liveTs = normalizeTsMs(live?.updatedAt ?? live?.createdAt);
    const existing = bySession.get(entry.sessionId);
    const kindPriority = { main: 3, topic: 2, chat: 1 } as const;
    const resolvedKind =
      existing && kindPriority[existing.kind] >= kindPriority[entry.kind]
        ? existing.kind
        : entry.kind;
    bySession.set(entry.sessionId, {
      sessionId: entry.sessionId,
      botId: norm.id,
      title: liveTitle || entry.title || existing?.title || entry.sessionId,
      updatedAtMs: Math.max(liveTs, entry.updatedAtMs, existing?.updatedAtMs ?? 0),
      kind: resolvedKind,
    });
  };

  if (norm.avatar.canonicalSessionId) {
    upsert({
      sessionId: norm.avatar.canonicalSessionId,
      botId: norm.id,
      title: norm.name,
      updatedAtMs: norm.updatedAt,
      kind: 'main',
    });
  }

  for (const th of listCompanionDmThreads(norm.id)) {
    upsert({
      sessionId: th.sessionId,
      botId: norm.id,
      title: th.title,
      updatedAtMs: th.updatedAtMs,
      kind: 'topic',
    });
  }

  for (const entry of listCompanionHistoryEntries(norm.id)) {
    upsert(entry);
  }

  const prefix = `[${norm.name}]`;
  for (const s of unwrapped) {
    if (s.title?.trim().startsWith(prefix)) {
      upsert({
        sessionId: s.id,
        botId: norm.id,
        title: s.title.trim(),
        updatedAtMs: normalizeTsMs(s.updatedAt ?? s.createdAt),
        kind: norm.avatar.canonicalSessionId === s.id ? 'main' : 'chat',
      });
    }
  }

  return Array.from(bySession.values()).sort((a, b) => {
    if (a.kind === 'main' && b.kind !== 'main') return -1;
    if (b.kind === 'main' && a.kind !== 'main') return 1;
    return b.updatedAtMs - a.updatedAtMs;
  });
}

export async function loadCompanionHistorySessions(
  bot: RawBotProfile,
): Promise<CompanionHistoryEntry[]> {
  const liveSessions = await apiRequest<LiveSessionSummary[]>('/api/v1/sessions').catch(
    () => [] as LiveSessionSummary[],
  );
  return mergeCompanionHistoryWithSessions({
    bot,
    liveSessions: Array.isArray(liveSessions) ? liveSessions : [],
  });
}
