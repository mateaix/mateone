import type { CompanionMemoryCategory } from '../../lib/collabHubApi';

export interface CompanionDmThread {
  id: string;
  botId: string;
  sessionId: string;
  title: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CompanionLearningReceipt {
  id: string;
  botId: string;
  messageId: string;
  memoryId: string;
  category: CompanionMemoryCategory;
  summary: string;
  content: string;
  createdAtMs: number;
}

export interface GroupQuoteMeta {
  messageId: string;
  senderName: string;
  senderId: string;
  senderType: 'user' | 'bot';
  excerpt: string;
}

export interface GroupMessageMeta {
  engine?: string;
  inputTokens?: number;
  outputTokens?: number;
  durationMs?: number;
  promptPreview?: string;
  quote?: GroupQuoteMeta | null;
  stopped?: boolean;
  toolCount?: number;
}

export type GroupReactionsMap = Record<string, string[]>;
export type MentionKind = 'self' | 'all' | 'bot';

export interface MentionSegment {
  text: string;
  kind?: MentionKind;
}

export type GroupNotificationMode = 'all' | 'mentions' | 'none';

export interface GroupUnreadState {
  unreadCount: number;
  mentionMeCount: number;
  lastReadAtMs: number;
}

export interface SidebarGroupBadge {
  showBlueMention: boolean;
  blueMentionCount: number;
  showGrayUnread: boolean;
  grayUnreadCount: number;
  showMutedIcon: boolean;
  collapsedBlueDot: boolean;
  collapsedGrayContribution: number;
}

export interface SessionContextReset {
  sessionId: string;
  afterMessageId: string | null;
  resetAtMs: number;
}

export const GROUP_UNREAD_UPDATED_EVENT = 'mateone:group-unread-updated';
export const CONTEXT_RESET_UPDATED_EVENT = 'mateone:context-reset-updated';

const DM_THREADS_KEY = 'mateone.companion.dmThreads.v1';
const LEARNING_RECEIPTS_KEY = 'mateone.companion.learningReceipts.v1';
const GROUP_REACTIONS_KEY = 'mateone.group.reactions.v1';
const GROUP_NOTIFY_MODE_KEY = 'mateone.group.notifyMode.v1';
const GROUP_UNREAD_KEY = 'mateone.group.unread.v1';
const CONTEXT_RESET_KEY = 'mateone.companion.contextReset.v1';

const MAX_THREADS_PER_BOT = 30;
const MAX_RECEIPTS_PER_BOT = 120;

function readStorageJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function listCompanionDmThreads(botId: string): CompanionDmThread[] {
  const all = readStorageJson<Record<string, CompanionDmThread[]>>(DM_THREADS_KEY, {});
  const list = all[botId];
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export function saveCompanionDmThread(thread: CompanionDmThread): CompanionDmThread[] {
  const all = readStorageJson<Record<string, CompanionDmThread[]>>(DM_THREADS_KEY, {});
  const existing = Array.isArray(all[thread.botId]) ? all[thread.botId] : [];
  const filtered = existing.filter((item) => item.id !== thread.id && item.sessionId !== thread.sessionId);
  const next = [thread, ...filtered].slice(0, MAX_THREADS_PER_BOT);
  all[thread.botId] = next;
  writeStorageJson(DM_THREADS_KEY, all);
  return next;
}

export function removeCompanionDmThread(botId: string, threadId: string): CompanionDmThread[] {
  const all = readStorageJson<Record<string, CompanionDmThread[]>>(DM_THREADS_KEY, {});
  const existing = Array.isArray(all[botId]) ? all[botId] : [];
  const next = existing.filter((item) => item.id !== threadId);
  all[botId] = next;
  writeStorageJson(DM_THREADS_KEY, all);
  return next;
}

export function findCompanionIdForDmSession(sessionId: string | null | undefined): string | null {
  if (!sessionId) return null;
  const all = readStorageJson<Record<string, CompanionDmThread[]>>(DM_THREADS_KEY, {});
  for (const [botId, threads] of Object.entries(all)) {
    if (Array.isArray(threads) && threads.some((th) => th.sessionId === sessionId)) {
      return botId;
    }
  }
  const hist = readStorageJson<Record<string, Array<{ sessionId: string }>>>(
    'mateone.companion.history.v1',
    {},
  );
  for (const [botId, entries] of Object.entries(hist)) {
    if (Array.isArray(entries) && entries.some((entry) => entry.sessionId === sessionId)) {
      return botId;
    }
  }
  return null;
}

export function listLearningReceipts(botId: string): CompanionLearningReceipt[] {
  const all = readStorageJson<Record<string, CompanionLearningReceipt[]>>(LEARNING_RECEIPTS_KEY, {});
  const list = all[botId];
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export function addLearningReceipt(receipt: CompanionLearningReceipt): CompanionLearningReceipt[] {
  const all = readStorageJson<Record<string, CompanionLearningReceipt[]>>(LEARNING_RECEIPTS_KEY, {});
  const existing = Array.isArray(all[receipt.botId]) ? all[receipt.botId] : [];
  const next = [receipt, ...existing.filter((r) => r.id !== receipt.id)].slice(0, MAX_RECEIPTS_PER_BOT);
  all[receipt.botId] = next;
  writeStorageJson(LEARNING_RECEIPTS_KEY, all);
  return next;
}

export function removeLearningReceipt(botId: string, receiptId: string): CompanionLearningReceipt[] {
  const all = readStorageJson<Record<string, CompanionLearningReceipt[]>>(LEARNING_RECEIPTS_KEY, {});
  const existing = Array.isArray(all[botId]) ? all[botId] : [];
  const next = existing.filter((r) => r.id !== receiptId);
  all[botId] = next;
  writeStorageJson(LEARNING_RECEIPTS_KEY, all);
  return next;
}

export function extractLearningCandidate(text: string): string {
  if (!text) return '';
  const withoutFences = text.replace(/```[\s\S]*?```/g, ' ');
  const lines = withoutFences
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 4 && !line.startsWith('|') && !/^#{1,6}\s+/.test(line))
    .map((line) => line.replace(/^[-*+]\s+/, '').replace(/^\d+\.\s+/, '').trim())
    .filter((line) => line.length >= 4);
  const first = lines[0] ?? '';
  const cleaned = first.replace(/\s+/g, ' ').replace(/[*_`]/g, '').trim();
  if (cleaned.length <= 140) return cleaned;
  return `${cleaned.slice(0, 137).trimEnd()}...`;
}

export function parseGroupMessageMeta(metadataJson: string | null | undefined): GroupMessageMeta {
  if (!metadataJson) return {};
  try {
    const parsed = JSON.parse(metadataJson) as Record<string, unknown>;
    const rawQuote = parsed.quote;
    let quote: GroupQuoteMeta | null = null;
    if (rawQuote && typeof rawQuote === 'object') {
      const q = rawQuote as Record<string, unknown>;
      if (typeof q.messageId === 'string' && typeof q.excerpt === 'string') {
        quote = {
          messageId: q.messageId,
          senderName: typeof q.senderName === 'string' ? q.senderName : 'User',
          senderId: typeof q.senderId === 'string' ? q.senderId : 'user',
          senderType: q.senderType === 'bot' ? 'bot' : 'user',
          excerpt: q.excerpt,
        };
      }
    }
    return {
      engine: typeof parsed.engine === 'string' ? parsed.engine : undefined,
      inputTokens: typeof parsed.inputTokens === 'number' ? parsed.inputTokens : undefined,
      outputTokens: typeof parsed.outputTokens === 'number' ? parsed.outputTokens : undefined,
      durationMs: typeof parsed.durationMs === 'number' ? parsed.durationMs : undefined,
      promptPreview: typeof parsed.promptPreview === 'string' ? parsed.promptPreview : undefined,
      quote,
      stopped: parsed.stopped === true ? true : undefined,
      toolCount: typeof parsed.toolCount === 'number' && parsed.toolCount > 0 ? parsed.toolCount : undefined,
    };
  } catch {
    return {};
  }
}

function reactionBucketKey(groupId: string, messageId: string): string {
  return `${groupId}::${messageId}`;
}

export function getGroupMessageReactions(groupId: string, messageId: string): GroupReactionsMap {
  const all = readStorageJson<Record<string, GroupReactionsMap>>(GROUP_REACTIONS_KEY, {});
  const map = all[reactionBucketKey(groupId, messageId)];
  if (!map || typeof map !== 'object') return {};
  return map;
}

export function toggleGroupMessageReaction(
  groupId: string,
  messageId: string,
  emoji: string,
  actorName: string,
): GroupReactionsMap {
  const all = readStorageJson<Record<string, GroupReactionsMap>>(GROUP_REACTIONS_KEY, {});
  const key = reactionBucketKey(groupId, messageId);
  const current: GroupReactionsMap = { ...(all[key] ?? {}) };
  const actors = Array.isArray(current[emoji]) ? [...current[emoji]] : [];
  const idx = actors.indexOf(actorName);
  if (idx >= 0) {
    actors.splice(idx, 1);
  } else {
    actors.push(actorName);
  }
  if (actors.length === 0) {
    delete current[emoji];
  } else {
    current[emoji] = actors;
  }
  if (Object.keys(current).length === 0) {
    delete all[key];
  } else {
    all[key] = current;
  }
  writeStorageJson(GROUP_REACTIONS_KEY, all);
  return current;
}

export function parseLayeredMentions(
  text: string,
  memberNames: string[],
  selfAliases: string[] = [],
): MentionSegment[] {
  if (!text) return [];
  const entries: Array<{ token: string; kind: MentionKind }> = [];
  const addEntry = (name: string, kind: MentionKind) => {
    const clean = name.trim();
    if (!clean) return;
    entries.push({ token: `@${clean}`, kind });
  };

  for (const alias of ['我', 'me', ...selfAliases]) {
    addEntry(alias, 'self');
  }
  for (const allTok of ['全体伙伴', '所有人', '全体', 'all']) {
    addEntry(allTok, 'all');
  }
  for (const member of memberNames) {
    addEntry(member, 'bot');
  }

  // Deduplicate by lowercase token keeping highest priority (self > all > bot) and longest first.
  const prio: Record<MentionKind, number> = { self: 3, all: 2, bot: 1 };
  const uniqueMap = new Map<string, { token: string; kind: MentionKind }>();
  for (const e of entries) {
    const key = e.token.toLowerCase();
    const prev = uniqueMap.get(key);
    if (!prev || prio[e.kind] > prio[prev.kind]) {
      uniqueMap.set(key, e);
    }
  }
  const sorted = Array.from(uniqueMap.values()).sort((a, b) => b.token.length - a.token.length);
  if (sorted.length === 0) return [{ text }];

  const segments: MentionSegment[] = [];
  let cursor = 0;
  let plainStart = 0;

  while (cursor < text.length) {
    if (text[cursor] === '@') {
      const sliceLower = text.slice(cursor).toLowerCase();
      let matched: { token: string; kind: MentionKind } | null = null;
      for (const candidate of sorted) {
        const candLower = candidate.token.toLowerCase();
        if (sliceLower.startsWith(candLower)) {
          const nextChar = text[cursor + candidate.token.length];
          const isAsciiWord = /^[a-z0-9]$/i.test(candidate.token[candidate.token.length - 1] ?? '');
          const boundaryOk = !nextChar || !isAsciiWord || !/^[a-z0-9_-]$/i.test(nextChar);
          if (boundaryOk) {
            matched = candidate;
            break;
          }
        }
      }
      if (matched) {
        if (cursor > plainStart) {
          segments.push({ text: text.slice(plainStart, cursor) });
        }
        segments.push({
          text: text.slice(cursor, cursor + matched.token.length),
          kind: matched.kind,
        });
        cursor += matched.token.length;
        plainStart = cursor;
        continue;
      }
    }
    cursor += 1;
  }

  if (plainStart < text.length) {
    segments.push({ text: text.slice(plainStart) });
  }
  return segments;
}

function dispatchGroupUnreadUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(GROUP_UNREAD_UPDATED_EVENT));
  }
}

export function getGroupNotificationMode(groupId: string): GroupNotificationMode {
  const all = readStorageJson<Record<string, GroupNotificationMode>>(GROUP_NOTIFY_MODE_KEY, {});
  const val = all[groupId];
  return val === 'mentions' || val === 'none' ? val : 'all';
}

export function setGroupNotificationMode(
  groupId: string,
  mode: GroupNotificationMode,
): GroupNotificationMode {
  const all = readStorageJson<Record<string, GroupNotificationMode>>(GROUP_NOTIFY_MODE_KEY, {});
  all[groupId] = mode;
  writeStorageJson(GROUP_NOTIFY_MODE_KEY, all);
  dispatchGroupUnreadUpdated();
  return mode;
}

export function cycleGroupNotificationMode(groupId: string): GroupNotificationMode {
  const cur = getGroupNotificationMode(groupId);
  const next: GroupNotificationMode =
    cur === 'all' ? 'mentions' : cur === 'mentions' ? 'none' : 'all';
  return setGroupNotificationMode(groupId, next);
}

export function getGroupUnread(groupId: string): GroupUnreadState {
  const all = readStorageJson<Record<string, Partial<GroupUnreadState>>>(GROUP_UNREAD_KEY, {});
  const entry = all[groupId];
  return {
    unreadCount: Math.max(0, Number(entry?.unreadCount ?? 0) || 0),
    mentionMeCount: Math.max(0, Number(entry?.mentionMeCount ?? 0) || 0),
    lastReadAtMs: Number(entry?.lastReadAtMs ?? 0) || 0,
  };
}

export function recordGroupIncomingMessage(
  groupId: string,
  opts: { mentionsMe: boolean },
): GroupUnreadState {
  const all = readStorageJson<Record<string, GroupUnreadState>>(GROUP_UNREAD_KEY, {});
  const prev = getGroupUnread(groupId);
  const next: GroupUnreadState = {
    unreadCount: prev.unreadCount + 1,
    mentionMeCount: prev.mentionMeCount + (opts.mentionsMe ? 1 : 0),
    lastReadAtMs: prev.lastReadAtMs,
  };
  all[groupId] = next;
  writeStorageJson(GROUP_UNREAD_KEY, all);
  dispatchGroupUnreadUpdated();
  return next;
}

export function markGroupRead(groupId: string): void {
  const all = readStorageJson<Record<string, GroupUnreadState>>(GROUP_UNREAD_KEY, {});
  const prev = all[groupId];
  const next: GroupUnreadState = {
    unreadCount: 0,
    mentionMeCount: 0,
    lastReadAtMs: Date.now(),
  };
  all[groupId] = next;
  writeStorageJson(GROUP_UNREAD_KEY, all);
  if (!prev || prev.unreadCount > 0 || prev.mentionMeCount > 0) {
    dispatchGroupUnreadUpdated();
  }
}

export function hasSelfMention(text: string, selfAliases: string[] = []): boolean {
  if (!text) return false;
  return parseLayeredMentions(text, [], selfAliases).some((seg) => seg.kind === 'self');
}

export function computeSidebarGroupBadge(
  unread: GroupUnreadState,
  mode: GroupNotificationMode,
): SidebarGroupBadge {
  const showBlueMention = mode !== 'none' && unread.mentionMeCount > 0;
  const blueMentionCount = showBlueMention ? unread.mentionMeCount : 0;
  const showGrayUnread = mode === 'all' && unread.unreadCount > 0 && !showBlueMention;
  const grayUnreadCount = mode === 'all' ? unread.unreadCount : 0;
  const showMutedIcon = mode === 'none' || (mode === 'mentions' && !showBlueMention);
  const collapsedBlueDot = showBlueMention;
  const collapsedGrayContribution = mode === 'all' && !showBlueMention ? unread.unreadCount : 0;
  return {
    showBlueMention,
    blueMentionCount,
    showGrayUnread,
    grayUnreadCount,
    showMutedIcon,
    collapsedBlueDot,
    collapsedGrayContribution,
  };
}

function dispatchContextResetUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CONTEXT_RESET_UPDATED_EVENT));
  }
}

export function getSessionContextReset(
  sessionId: string | null | undefined,
): SessionContextReset | null {
  if (!sessionId) return null;
  const all = readStorageJson<Record<string, SessionContextReset>>(CONTEXT_RESET_KEY, {});
  const entry = all[sessionId];
  if (!entry || typeof entry.resetAtMs !== 'number') return null;
  return entry;
}

export function setSessionContextReset(
  sessionId: string,
  afterMessageId: string | null,
): SessionContextReset {
  const all = readStorageJson<Record<string, SessionContextReset>>(CONTEXT_RESET_KEY, {});
  const entry: SessionContextReset = {
    sessionId,
    afterMessageId,
    resetAtMs: Date.now(),
  };
  all[sessionId] = entry;
  writeStorageJson(CONTEXT_RESET_KEY, all);
  dispatchContextResetUpdated();
  return entry;
}

export function clearSessionContextReset(sessionId: string): void {
  const all = readStorageJson<Record<string, SessionContextReset>>(CONTEXT_RESET_KEY, {});
  if (!(sessionId in all)) return;
  delete all[sessionId];
  writeStorageJson(CONTEXT_RESET_KEY, all);
  dispatchContextResetUpdated();
}

export function handleContextResetCommand(
  sessionId: string | null | undefined,
  messages: Array<{ id: string }>,
): boolean {
  if (!sessionId) return false;
  const afterMessageId = messages.length > 0 ? messages[messages.length - 1].id : null;
  setSessionContextReset(sessionId, afterMessageId);
  return true;
}

export function sliceMessagesAfterReset<T extends { id: string; createdAt?: number }>(
  sessionId: string | null | undefined,
  messages: T[],
): T[] {
  const reset = getSessionContextReset(sessionId);
  if (!reset) return messages;
  if (reset.afterMessageId) {
    const idx = messages.findIndex((m) => m.id === reset.afterMessageId);
    if (idx >= 0) {
      return messages.slice(idx + 1);
    }
  }
  return messages.filter((m) => typeof m.createdAt === 'number' && m.createdAt > reset.resetAtMs);
}

export function listAllCompanionDmThreads(): CompanionDmThread[] {
  const all = readStorageJson<Record<string, CompanionDmThread[]>>(DM_THREADS_KEY, {});
  const out: CompanionDmThread[] = [];
  for (const list of Object.values(all)) {
    if (Array.isArray(list)) out.push(...list);
  }
  return out.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export function listAllLearningReceipts(): CompanionLearningReceipt[] {
  const all = readStorageJson<Record<string, CompanionLearningReceipt[]>>(LEARNING_RECEIPTS_KEY, {});
  const out: CompanionLearningReceipt[] = [];
  for (const list of Object.values(all)) {
    if (Array.isArray(list)) out.push(...list);
  }
  return out.sort((a, b) => b.createdAtMs - a.createdAtMs);
}
