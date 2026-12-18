import { getConnectionConfig } from './connection';
import type {
  StoredOrcaSavedTeam,
  StoredOrcaTeam,
  StoredOrcaWorker,
} from './localOrcaStore';
import type {
  BotGroup,
  BotGroupMember,
  BotGroupMessage,
  BotGroupPlanWithSteps,
} from '../features/bots/companionTypes';

export interface LocalStoreStatsView {
  dbPath: string;
  sessionsCount: number;
  unsyncedSessionsCount: number;
  messagesCount: number;
  botsCount: number;
  providersCount: number;
  favoritesCount: number;
  memoriesCount: number;
  goalsCount: number;
}

export interface StoredSessionRecord {
  id: string;
  accountId: string;
  title: string;
  harnessKind: string;
  providerId: string | null;
  modelId: string | null;
  workingDir: string;
  status: string;
  snoozedUntil: number | null;
  archivedAt: number | null;
  lastUserMessageAt: number | null;
  lastAssistantMessageAt: number | null;
  createdAt: number;
  updatedAt: number;
  source: string;
  imInboxBound: boolean;
  syncedRemoteId?: string | null;
}

export interface StoredMessageRecord {
  id: string;
  sessionId: string;
  seq: number;
  role: string;
  harnessKind: string | null;
  senderName: string | null;
  contentText: string;
  toolCallsJson?: string | null;
  usageJson: string | null;
  createdAt: number;
}

export interface StoredBotRecord {
  id: string;
  name: string;
  avatarJson?: string;
  rolePrompt: string | null;
  systemPrompt: string | null;
  systemInstructions?: string | null;
  defaultHarness: string;
  defaultModel: string | null;
  skillsJson?: string;
  toolsJson?: string;
  avatarEmoji: string | null;
  version: number;
  isCloud?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StoredProviderRecord {
  id: string;
  name: string;
  protocolType: string;
  baseUrl: string;
  apiKey?: string | null;
  apiKeyMasked: string;
  modelsJson: string;
  shareEnabled: boolean;
  enabled: boolean;
  ownedByCaller: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StoredFavoriteRecord {
  id: string;
  providerId: string;
  modelId: string;
  createdAt: number;
}

export interface StoredMemoryRecord {
  id: string;
  scope: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface StoredGoalRecord {
  id: string;
  title: string;
  description: string | null;
  status: string;
  progressPct: number;
  createdAt: number;
  updatedAt: number;
}

export interface StoredImBindingRecord {
  id: string;
  accountId: string;
  platform: string;
  externalChannelId: string;
  sessionId: string;
  botId: string | null;
  workingDir: string | null;
  groupPolicy: string;
  credentialsMasked: string;
  credentialsSecret?: string | null;
  syncCursor: string | null;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StoredImMessageRecord {
  id: string;
  bindingId: string;
  direction: string;
  externalMessageId: string;
  senderId: string;
  contentText: string;
  status: string;
  createdAt: number;
}

export interface StoredImDefaultsRecord {
  defaultBotId: string | null;
  defaultWorkingDir: string | null;
  groupPolicy: string;
  autoChunk: boolean;
}

export interface StoredWorkflowDagRecord {
  id: string;
  tenantId: string | null;
  accountId: string;
  name: string;
  description: string | null;
  definitionJson: string;
  status: string;
  createdAt: number;
  updatedAt: number;
}

export interface StoredWorkflowRunRecord {
  id: string;
  dagId: string;
  status: string;
  nodeStatesJson: string;
  createdAt: number;
  finishedAt: number | null;
}

export interface BrowserFallbackState {
  sessions: StoredSessionRecord[];
  messages: Record<string, StoredMessageRecord[]>;
  bots: StoredBotRecord[];
  providers: StoredProviderRecord[];
  favorites: StoredFavoriteRecord[];
  memories: StoredMemoryRecord[];
  goals: StoredGoalRecord[];
  imBindings?: StoredImBindingRecord[];
  imMessages?: Record<string, StoredImMessageRecord[]>;
  imDefaults?: StoredImDefaultsRecord;
  workflows?: StoredWorkflowDagRecord[];
  workflowRuns?: StoredWorkflowRunRecord[];
  botGroups?: BotGroup[];
  botGroupMembers?: BotGroupMember[];
  botGroupMessages?: BotGroupMessage[];
  botGroupPlans?: BotGroupPlanWithSteps[];
  orcaTeams?: StoredOrcaTeam[];
  orcaWorkers?: StoredOrcaWorker[];
  orcaSavedTeams?: StoredOrcaSavedTeam[];
  prefs?: {
    region: string;
    titleModel: string;
    compactionModel: string;
    memoryModel: string;
    utilityModel: string;
    contextCompactThresholdPct: number;
  };
}

export const OFFLINE_IM_PLATFORMS = [
  { platform: 'feishu', maxMessageChars: 4000, adapterRegistered: true },
  { platform: 'dingtalk', maxMessageChars: 4000, adapterRegistered: true },
  { platform: 'wecom', maxMessageChars: 4000, adapterRegistered: true },
  { platform: 'wechat', maxMessageChars: 4000, adapterRegistered: true },
  { platform: 'slack', maxMessageChars: 4000, adapterRegistered: true },
  { platform: 'telegram', maxMessageChars: 4096, adapterRegistered: true },
  { platform: 'discord', maxMessageChars: 2000, adapterRegistered: true },
  { platform: 'imessage', maxMessageChars: 4000, adapterRegistered: true },
];

export const FALLBACK_STORAGE_KEY = 'mateone.local_workspace.v1';
export const RUNTIME_TIMEOUT_MS = 3000;

export function readBrowserFallback(): BrowserFallbackState {
  try {
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BrowserFallbackState>;
      return {
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        messages: parsed.messages && typeof parsed.messages === 'object' ? parsed.messages : {},
        bots: Array.isArray(parsed.bots) ? parsed.bots : [],
        providers: Array.isArray(parsed.providers) ? parsed.providers : [],
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
        memories: Array.isArray(parsed.memories) ? parsed.memories : [],
        goals: Array.isArray(parsed.goals) ? parsed.goals : [],
        imBindings: Array.isArray(parsed.imBindings) ? parsed.imBindings : [],
        imMessages:
          parsed.imMessages && typeof parsed.imMessages === 'object' ? parsed.imMessages : {},
        imDefaults:
          parsed.imDefaults && typeof parsed.imDefaults === 'object'
            ? parsed.imDefaults
            : {
                defaultBotId: null,
                defaultWorkingDir: null,
                groupPolicy: 'mention_only',
                autoChunk: true,
              },
        workflows: Array.isArray(parsed.workflows) ? parsed.workflows : undefined,
        workflowRuns: Array.isArray(parsed.workflowRuns) ? parsed.workflowRuns : [],
        botGroups: Array.isArray(parsed.botGroups) ? parsed.botGroups : [],
        botGroupMembers: Array.isArray(parsed.botGroupMembers) ? parsed.botGroupMembers : [],
        botGroupMessages: Array.isArray(parsed.botGroupMessages) ? parsed.botGroupMessages : [],
        botGroupPlans: Array.isArray(parsed.botGroupPlans) ? parsed.botGroupPlans : [],
        orcaTeams: Array.isArray(parsed.orcaTeams) ? parsed.orcaTeams : [],
        orcaWorkers: Array.isArray(parsed.orcaWorkers) ? parsed.orcaWorkers : [],
        orcaSavedTeams: Array.isArray(parsed.orcaSavedTeams) ? parsed.orcaSavedTeams : [],
        prefs: parsed.prefs,
      };
    }
  } catch {
    // ignore corrupted local storage
  }
  return {
    sessions: [],
    messages: {},
    bots: [],
    providers: [],
    favorites: [],
    memories: [],
    goals: [],
    imBindings: [],
    imMessages: {},
    imDefaults: {
      defaultBotId: null,
      defaultWorkingDir: null,
      groupPolicy: 'mention_only',
      autoChunk: true,
    },
    workflows: undefined,
    workflowRuns: [],
  };
}

export function writeBrowserFallback(state: BrowserFallbackState): void {
  try {
    localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function maskKey(key?: string | null): string {
  const k = (key ?? '').trim();
  if (!k) return '';
  if (k.length <= 8) return '****';
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

export function makeSessionView(s: StoredSessionRecord, msgCount: number, now = Date.now()) {
  const isArchived = s.status === 'archived' || Boolean(s.archivedAt);
  const isSnoozed = !isArchived && Boolean(s.snoozedUntil && s.snoozedUntil > now);
  const isWorking =
    !isArchived &&
    !isSnoozed &&
    Boolean(s.lastUserMessageAt && (!s.lastAssistantMessageAt || s.lastUserMessageAt > s.lastAssistantMessageAt));
  const inboxSection = isArchived ? 'archived' : isSnoozed ? 'snoozed' : isWorking ? 'working' : 'inbox';
  const priorityRank = isArchived ? 3 : isSnoozed ? 2 : isWorking ? 0 : 1;
  return {
    session: s,
    inboxSection,
    priorityRank,
    messageCount: msgCount,
  };
}

export async function runtimeStoreFetch<T>(
  subpath: string,
  init: RequestInit = {},
  timeoutMs = RUNTIME_TIMEOUT_MS,
): Promise<T> {
  const cfg = getConnectionConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  try {
    const res = await fetch(`${cfg.localRuntimeUrl}${subpath}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(text || `Local store HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function withRuntimeOrBrowserFallback<R = unknown>(
  runtimeFn: () => Promise<R>,
  browserFn: () => R,
): Promise<R> {
  try {
    return await runtimeFn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isNetwork =
      err instanceof TypeError ||
      (err instanceof Error && err.name === 'AbortError') ||
      msg.includes('Failed to fetch') ||
      msg.includes('NetworkError') ||
      msg.includes('Load failed');
    if (isNetwork) {
      return browserFn();
    }
    throw err;
  }
}

export function parseJsonBody(options: RequestInit): Record<string, unknown> {
  if (!options.body || typeof options.body !== 'string') return {};
  try {
    return JSON.parse(options.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}
