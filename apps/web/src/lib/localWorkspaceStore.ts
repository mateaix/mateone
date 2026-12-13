import { getConnectionConfig, isTauriDesktop, resolveBackendUrl } from './connection';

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

interface StoredSessionRecord {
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

interface StoredMessageRecord {
  id: string;
  sessionId: string;
  seq: number;
  role: string;
  harnessKind: string | null;
  senderName: string | null;
  contentText: string;
  usageJson: string | null;
  createdAt: number;
}

interface StoredBotRecord {
  id: string;
  name: string;
  rolePrompt: string | null;
  systemPrompt: string | null;
  defaultHarness: string;
  defaultModel: string | null;
  avatarEmoji: string | null;
  version: number;
  createdAt: number;
  updatedAt: number;
}

interface StoredProviderRecord {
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

interface StoredFavoriteRecord {
  id: string;
  providerId: string;
  modelId: string;
  createdAt: number;
}

interface StoredMemoryRecord {
  id: string;
  scope: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

interface StoredGoalRecord {
  id: string;
  title: string;
  description: string | null;
  status: string;
  progressPct: number;
  createdAt: number;
  updatedAt: number;
}

interface StoredImBindingRecord {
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

interface StoredImMessageRecord {
  id: string;
  bindingId: string;
  direction: string;
  externalMessageId: string;
  senderId: string;
  contentText: string;
  status: string;
  createdAt: number;
}

interface StoredImDefaultsRecord {
  defaultBotId: string | null;
  defaultWorkingDir: string | null;
  groupPolicy: string;
  autoChunk: boolean;
}

interface StoredWorkflowDagRecord {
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

interface StoredWorkflowRunRecord {
  id: string;
  dagId: string;
  status: string;
  nodeStatesJson: string;
  createdAt: number;
  finishedAt: number | null;
}

const DEFAULT_OFFLINE_WORKFLOW_DEFINITION = JSON.stringify(
  {
    nodes: [
      { id: 'plan', label: 'Plan Task', nodeType: 'FAN_OUT' },
      { id: 'rust', label: 'Rust Audit', nodeType: 'AGENT' },
      { id: 'java', label: 'Java Audit', nodeType: 'TOOL' },
      { id: 'gate', label: 'Human Gate', nodeType: 'APPROVAL' },
      { id: 'ship', label: 'Merge & Ship', nodeType: 'MERGE' },
    ],
    edges: [
      { from: 'plan', to: 'rust' },
      { from: 'plan', to: 'java' },
      { from: 'rust', to: 'gate' },
      { from: 'java', to: 'gate' },
      { from: 'gate', to: 'ship' },
    ],
  },
  null,
  2,
);

function parseLocalWorkflowDefinition(definitionJson: string): {
  nodes: Array<{ id: string; label?: string; nodeType?: string }>;
  edges: Array<{ from: string; to: string }>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(definitionJson);
  } catch {
    throw new Error('Invalid DAG JSON syntax');
  }
  const obj = parsed as { nodes?: unknown; edges?: unknown } | null;
  if (!obj || !Array.isArray(obj.nodes) || obj.nodes.length === 0) {
    throw new Error('DAG definition must contain a non-empty nodes array');
  }
  const nodes = obj.nodes.map((n) => {
    const rec = n as { id?: unknown; label?: unknown; nodeType?: unknown };
    const id = String(rec?.id ?? '').trim();
    if (!id) throw new Error('Every DAG node must have a non-empty id');
    return {
      id,
      label: typeof rec.label === 'string' ? rec.label : id,
      nodeType: typeof rec.nodeType === 'string' ? rec.nodeType : 'AGENT',
    };
  });
  const edges = Array.isArray(obj.edges)
    ? obj.edges.map((e) => {
        const rec = e as { from?: unknown; to?: unknown };
        return {
          from: String(rec?.from ?? '').trim(),
          to: String(rec?.to ?? '').trim(),
        };
      })
    : [];
  return { nodes, edges };
}

function computeLocalDagWaves(definitionJson: string): {
  nodes: Array<{ id: string; label?: string; nodeType?: string }>;
  waves: string[][];
} {
  const { nodes, edges } = parseLocalWorkflowDefinition(definitionJson);
  const idSet = new Set(nodes.map((n) => n.id));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of idSet) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const edge of edges) {
    if (!idSet.has(edge.from) || !idSet.has(edge.to)) {
      throw new Error(`Invalid edge ${edge.from} -> ${edge.to}: unknown node id`);
    }
    if (edge.from === edge.to) {
      throw new Error(`Self-loop detected on node ${edge.from}`);
    }
    adj.get(edge.from)!.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }
  const waves: string[][] = [];
  let queue = nodes.map((n) => n.id).filter((id) => (inDegree.get(id) ?? 0) === 0);
  let visited = 0;
  while (queue.length > 0) {
    waves.push(queue);
    const next: string[] = [];
    for (const u of queue) {
      visited += 1;
      for (const v of adj.get(u) ?? []) {
        const deg = (inDegree.get(v) ?? 0) - 1;
        inDegree.set(v, deg);
        if (deg === 0) next.push(v);
      }
    }
    queue = next;
  }
  if (visited !== nodes.length) {
    throw new Error('DAG contains a cycle');
  }
  return { nodes, waves };
}

function advanceLocalWorkflowWaves(
  waves: string[][],
  nodes: Array<{ id: string; nodeType?: string }>,
  states: Record<string, string>,
): string {
  const typeById = new Map(nodes.map((n) => [n.id, (n.nodeType ?? 'AGENT').toUpperCase()]));
  for (const wave of waves) {
    let anyPendingInWave = false;
    for (const nodeId of wave) {
      const st = states[nodeId] ?? 'PENDING';
      if (st === 'REJECTED') return 'REJECTED';
      if (st === 'WAITING_APPROVAL') return 'WAITING_APPROVAL';
      if (st === 'COMPLETED') continue;
      if (typeById.get(nodeId) === 'APPROVAL') {
        states[nodeId] = 'WAITING_APPROVAL';
        anyPendingInWave = true;
      } else {
        states[nodeId] = 'COMPLETED';
      }
    }
    if (anyPendingInWave) {
      return 'WAITING_APPROVAL';
    }
  }
  return 'COMPLETED';
}

function ensureLocalWorkflowsSeeded(db: BrowserFallbackState): BrowserFallbackState {
  if (Array.isArray(db.workflows)) return db;
  const now = Date.now();
  const seededDag: StoredWorkflowDagRecord = {
    id: 'wf_release_review',
    tenantId: null,
    accountId: 'local-device',
    name: 'Release Review',
    description: 'Topological fan-out review with human approval checkpoint',
    definitionJson: DEFAULT_OFFLINE_WORKFLOW_DEFINITION,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  db.workflows = [seededDag];
  db.workflowRuns = Array.isArray(db.workflowRuns) ? db.workflowRuns : [];
  writeBrowserFallback(db);
  return db;
}

const OFFLINE_IM_PLATFORMS = [
  { platform: 'feishu', maxMessageChars: 4000, adapterRegistered: true },
  { platform: 'dingtalk', maxMessageChars: 4000, adapterRegistered: true },
  { platform: 'wecom', maxMessageChars: 4000, adapterRegistered: true },
  { platform: 'wechat', maxMessageChars: 4000, adapterRegistered: true },
  { platform: 'slack', maxMessageChars: 4000, adapterRegistered: true },
  { platform: 'telegram', maxMessageChars: 4096, adapterRegistered: true },
  { platform: 'discord', maxMessageChars: 2000, adapterRegistered: true },
  { platform: 'imessage', maxMessageChars: 4000, adapterRegistered: true },
];

interface BrowserFallbackState {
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
  prefs?: {
    region: string;
    titleModel: string;
    compactionModel: string;
    memoryModel: string;
    utilityModel: string;
    contextCompactThresholdPct: number;
  };
}

const FALLBACK_STORAGE_KEY = 'mateone.local_workspace.v1';
const RUNTIME_TIMEOUT_MS = 3000;

export function shouldUseLocalWorkspaceStore(): boolean {
  const cfg = getConnectionConfig();
  return cfg.mode === 'local' || (isTauriDesktop() && !cfg.backendUrl.trim());
}

function readBrowserFallback(): BrowserFallbackState {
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

function writeBrowserFallback(state: BrowserFallbackState): void {
  try {
    localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

function maskKey(key?: string | null): string {
  const k = (key ?? '').trim();
  if (!k) return '';
  if (k.length <= 8) return '****';
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

function makeSessionView(s: StoredSessionRecord, msgCount: number, now = Date.now()) {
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

async function runtimeStoreFetch<T>(subpath: string, init: RequestInit = {}): Promise<T> {
  const cfg = getConnectionConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RUNTIME_TIMEOUT_MS);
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

async function withRuntimeOrBrowserFallback<R = unknown>(
  runtimeFn: () => Promise<R>,
  browserFn: () => R,
): Promise<R> {
  try {
    return await runtimeFn();
  } catch (err) {
    // Only fall back to browser localStorage when Rust runtime daemon itself is unreachable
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

interface RawBridgePreset {
  id: string;
  name: string;
  nameEn?: string;
  category?: string;
  wireProtocol?: string;
  protocol?: string;
  defaultBaseUrl?: string;
  docsUrl?: string | null;
  brandKind?: string;
  isLocal?: boolean;
  supportsSharing?: boolean;
  supportsFastMode?: boolean;
  supportsSubscription?: boolean;
  runtimes?: Record<string, string>;
  models?: Array<{
    id: string;
    displayName?: string;
    providerId?: string;
    vendor?: string;
    modality?: string;
    capabilities?: {
      vision?: boolean;
      toolUse?: boolean;
      thinking?: boolean;
      effortLevels?: string[];
      defaultEffort?: string | null;
      contextWindow?: number;
      maxOutputTokens?: number;
      inputCostPerMtok?: number;
      outputCostPerMtok?: number;
    };
  }>;
}

async function buildOfflineCatalog() {
  const cfg = getConnectionConfig();
  let rustBridgeHealthy = false;
  let builtinProviders: unknown[] = [];

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RUNTIME_TIMEOUT_MS);
    try {
      const res = await fetch(`${cfg.localBridgeUrl}/v1/catalog/providers`, {
        signal: controller.signal,
      });
      if (res.ok) {
        rustBridgeHealthy = true;
        const json = (await res.json()) as { providers?: RawBridgePreset[] };
        builtinProviders = (json.providers ?? []).map((p) => ({
          id: p.id,
          name: p.name,
          nameEn: p.nameEn,
          category: p.category,
          protocol: p.protocol || p.wireProtocol || 'openai-chat',
          defaultBaseUrl: p.defaultBaseUrl ?? '',
          docsUrl: p.docsUrl ?? null,
          brandKind: p.brandKind,
          isLocal: Boolean(p.isLocal),
          supportsSharing: p.supportsSharing ?? true,
          supportsFastMode: Boolean(p.supportsFastMode),
          supportsSubscription: Boolean(p.supportsSubscription),
          runtimes: p.runtimes ?? {},
          models: (p.models ?? []).map((m) => ({
            id: m.id,
            displayName: m.displayName ?? m.id,
            providerId: m.providerId ?? p.id,
            vendor: m.vendor,
            modality: m.modality ?? 'chat',
            vision: Boolean(m.capabilities?.vision),
            toolUse: Boolean(m.capabilities?.toolUse ?? true),
            thinking: Boolean(m.capabilities?.thinking),
            effortLevels: m.capabilities?.effortLevels ?? [],
            defaultEffort: m.capabilities?.defaultEffort ?? null,
            contextWindow: m.capabilities?.contextWindow ?? 128000,
            maxOutputTokens: m.capabilities?.maxOutputTokens ?? 16384,
            inputCostPerMtok: m.capabilities?.inputCostPerMtok ?? 0,
            outputCostPerMtok: m.capabilities?.outputCostPerMtok ?? 0,
          })),
        }));
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    rustBridgeHealthy = false;
  }

  const [customProviders, favorites] = await Promise.all([
    withRuntimeOrBrowserFallback(
      () => runtimeStoreFetch<StoredProviderRecord[]>('/v1/local-store/providers'),
      () => readBrowserFallback().providers.map(({ apiKey: _ak, ...pub }) => pub),
    ),
    withRuntimeOrBrowserFallback(
      () => runtimeStoreFetch<StoredFavoriteRecord[]>('/v1/local-store/favorites'),
      () => readBrowserFallback().favorites,
    ),
  ]);

  return {
    rustBridgeHealthy,
    builtinProviders,
    customProviders,
    sharedProviders: [],
    favorites,
  };
}

function parseJsonBody(options: RequestInit): Record<string, unknown> {
  if (!options.body || typeof options.body !== 'string') return {};
  try {
    return JSON.parse(options.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function getLocalCustomProviderRuntime(providerId: string): Promise<{
  baseUrl: string;
  protocolType: string;
  apiKey?: string;
} | null> {
  return withRuntimeOrBrowserFallback(
    () =>
      runtimeStoreFetch<{ baseUrl: string; protocolType: string; apiKey?: string | null }>(
        `/v1/local-store/providers/${encodeURIComponent(providerId)}/secret`,
      ).then((r) => ({
        baseUrl: r.baseUrl,
        protocolType: r.protocolType,
        apiKey: r.apiKey ?? undefined,
      })),
    () => {
      const db = readBrowserFallback();
      const hit = db.providers.find((p) => p.id === providerId);
      if (!hit) return null;
      return {
        baseUrl: hit.baseUrl,
        protocolType: hit.protocolType,
        apiKey: hit.apiKey ?? undefined,
      };
    },
  ).catch(() => null);
}

export async function getLocalStoreStats(): Promise<LocalStoreStatsView | null> {
  try {
    return await runtimeStoreFetch<LocalStoreStatsView>('/v1/local-store/health');
  } catch {
    return null;
  }
}

export async function syncLocalWorkspaceToBackend(): Promise<{
  syncedSessions: number;
  skippedSessions: number;
}> {
  const cfg = getConnectionConfig();
  const token = (() => {
    try {
      return localStorage.getItem('mateone.accessToken');
    } catch {
      return null;
    }
  })();

  const all = await runtimeStoreFetch<
    Array<{ session: StoredSessionRecord }>
  >('/v1/local-store/sessions?includeArena=false');
  const unsynced = all
    .map((item) => item.session)
    .filter((s) => !s.syncedRemoteId && s.source !== 'arena');

  let syncedSessions = 0;
  let skippedSessions = 0;

  for (const s of unsynced) {
    try {
      const detail = await runtimeStoreFetch<{
        messages: StoredMessageRecord[];
      }>(`/v1/local-store/sessions/${encodeURIComponent(s.id)}`);

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const createRes = await fetch(resolveBackendUrl('/api/v1/sessions', cfg.backendUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: s.title,
          harnessKind: s.harnessKind,
          workingDir: s.workingDir || '.',
          providerId: s.providerId || undefined,
          modelId: s.modelId || undefined,
          imInboxBound: false,
        }),
      });
      if (!createRes.ok) {
        skippedSessions += 1;
        continue;
      }
      const createEnv = (await createRes.json()) as {
        success?: boolean;
        data?: { session?: { id?: string } };
      };
      const remoteId = createEnv.data?.session?.id;
      if (!createEnv.success || !remoteId) {
        skippedSessions += 1;
        continue;
      }

      for (const m of detail.messages ?? []) {
        await fetch(resolveBackendUrl(`/api/v1/sessions/${remoteId}/messages`, cfg.backendUrl), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            role: m.role,
            harnessKind: m.harnessKind || s.harnessKind,
            senderName: m.senderName || (m.role === 'user' ? 'User' : 'Assistant'),
            contentText: m.contentText,
            usageJson: m.usageJson || undefined,
          }),
        });
      }

      await runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(s.id)}/sync-mark`, {
        method: 'POST',
        body: JSON.stringify({ remoteId }),
      });
      syncedSessions += 1;
    } catch {
      skippedSessions += 1;
    }
  }

  return { syncedSessions, skippedSessions };
}

export async function handleLocalOfflineApiRequest<T>(
  rawPath: string,
  options: RequestInit = {},
): Promise<T> {
  return (await dispatchLocalOfflineApiRequest(rawPath, options)) as T;
}

async function dispatchLocalOfflineApiRequest(
  rawPath: string,
  options: RequestInit = {},
): Promise<unknown> {
  const url = new URL(rawPath, 'http://localhost');
  const path = url.pathname;
  const method = (options.method ?? 'GET').toUpperCase();
  const body = parseJsonBody(options);

  if (path === '/api/v1/auth/me' && method === 'GET') {
    return {
      id: 'local-offline',
      username: 'local',
      email: null,
      displayName: 'Local Mode (Offline)',
      region: 'local',
      locale: 'en',
      themeMode: 'dark',
      themeId: 'mateone-dark',
      skipLoginLocal: true,
      role: 'USER',
      devices: [
        {
          id: 'local-device',
          deviceName: 'Local Workstation',
          platform: 'desktop',
          appVersion: '0.1.0',
          online: true,
        },
      ],
    };
  }

  // ---- Sessions & Inbox ----
  if (path === '/api/v1/sessions/inbox' && method === 'GET') {
    return await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/sessions/inbox'),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const items = db.sessions
          .filter((s) => s.source !== 'arena')
          .map((s) => makeSessionView(s, (db.messages[s.id] ?? []).length, now));
        return {
          inbox: items.filter((i) => i.inboxSection === 'inbox'),
          working: items.filter((i) => i.inboxSection === 'working'),
          snoozed: items.filter((i) => i.inboxSection === 'snoozed'),
          archived: items.filter((i) => i.inboxSection === 'archived'),
        };
      },
    );
  }

  if (path === '/api/v1/sessions' && method === 'GET') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/sessions'),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        return db.sessions
          .filter((s) => s.source !== 'arena')
          .map((s) => makeSessionView(s, (db.messages[s.id] ?? []).length, now));
      },
    )) as unknown;
  }

  if (path === '/api/v1/sessions' && method === 'POST') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/sessions', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const session: StoredSessionRecord = {
          id: `loc_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
          accountId: 'local-offline',
          title: String(body.title || 'New Conversation'),
          harnessKind: String(body.harnessKind || 'claude-code'),
          providerId: (body.providerId as string | undefined) || null,
          modelId: (body.modelId as string | undefined) || null,
          workingDir: String(body.workingDir || '.'),
          status: 'active',
          snoozedUntil: null,
          archivedAt: null,
          lastUserMessageAt: null,
          lastAssistantMessageAt: null,
          createdAt: now,
          updatedAt: now,
          source: String(body.source || 'desktop-local'),
          imInboxBound: Boolean(body.imInboxBound),
        };
        db.sessions.unshift(session);
        db.messages[session.id] = [];
        writeBrowserFallback(db);
        return makeSessionView(session, 0, now);
      },
    )) as unknown;
  }

  const sessionShareMatch = path.match(/^\/api\/v1\/sessions\/([^/]+)\/shares$/);
  if (sessionShareMatch) {
    throw new Error('Share links require a connected remote Java backend (Switch out of Local Offline mode in Settings).');
  }

  const sessionMsgMatch = path.match(/^\/api\/v1\/sessions\/([^/]+)\/messages$/);
  if (sessionMsgMatch) {
    const sid = decodeURIComponent(sessionMsgMatch[1]);
    if (method === 'POST') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(sid)}/messages`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const s = db.sessions.find((item) => item.id === sid);
          if (!s) throw new Error('Session not found');
          const list = db.messages[sid] ?? [];
          const seq = list.length > 0 ? list[list.length - 1].seq + 1 : 1;
          const msg: StoredMessageRecord = {
            id: `lmsg_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
            sessionId: sid,
            seq,
            role: String(body.role || 'user'),
            harnessKind: (body.harnessKind as string | undefined) || null,
            senderName: (body.senderName as string | undefined) || null,
            contentText: String(body.contentText ?? ''),
            usageJson: (body.usageJson as string | undefined) || null,
            createdAt: now,
          };
          list.push(msg);
          db.messages[sid] = list;
          if (msg.role === 'user') {
            s.lastUserMessageAt = now;
            s.snoozedUntil = null;
          } else if (msg.role === 'assistant') {
            s.lastAssistantMessageAt = now;
          }
          s.updatedAt = now;
          writeBrowserFallback(db);
          return msg;
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      const fromSeq = Number(url.searchParams.get('fromSeq') ?? '1') || 1;
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(
            `/v1/local-store/sessions/${encodeURIComponent(sid)}/messages?fromSeq=${fromSeq}`,
            { method: 'DELETE' },
          ),
        () => {
          const db = readBrowserFallback();
          db.messages[sid] = (db.messages[sid] ?? []).filter((m) => m.seq < fromSeq);
          writeBrowserFallback(db);
          return { removed: true };
        },
      )) as unknown;
    }
  }

  const sessionActionMatch = path.match(
    /^\/api\/v1\/sessions\/([^/]+)\/(handoff|snooze|archive|unarchive|complete)$/,
  );
  if (sessionActionMatch && method === 'POST') {
    const sid = decodeURIComponent(sessionActionMatch[1]);
    const action = sessionActionMatch[2];
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(sid)}/${action}`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const s = db.sessions.find((item) => item.id === sid);
        if (!s) throw new Error('Session not found');
        if (action === 'handoff') {
          s.harnessKind = String(body.targetHarness || s.harnessKind);
        } else if (action === 'snooze') {
          const mins = Number(body.minutes ?? 120);
          s.snoozedUntil = Number(body.snoozeUntil ?? body.snoozedUntil ?? now + mins * 60_000);
        } else if (action === 'archive' || action === 'complete') {
          s.status = 'archived';
          s.archivedAt = now;
          s.snoozedUntil = null;
        } else if (action === 'unarchive') {
          s.status = 'active';
          s.archivedAt = null;
          s.snoozedUntil = null;
        }
        s.updatedAt = now;
        writeBrowserFallback(db);
        return makeSessionView(s, (db.messages[sid] ?? []).length, now);
      },
    )) as unknown;
  }

  const sessionIdMatch = path.match(/^\/api\/v1\/sessions\/([^/]+)$/);
  if (sessionIdMatch) {
    const sid = decodeURIComponent(sessionIdMatch[1]);
    if (method === 'GET') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () => runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(sid)}`),
        () => {
          const db = readBrowserFallback();
          const s = db.sessions.find((item) => item.id === sid);
          if (!s) throw new Error('Session not found');
          const msgs = db.messages[sid] ?? [];
          return { session: makeSessionView(s, msgs.length), messages: msgs };
        },
      )) as unknown;
    }
    if (method === 'PATCH') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(sid)}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const s = db.sessions.find((item) => item.id === sid);
          if (!s) throw new Error('Session not found');
          if (typeof body.title === 'string' && body.title.trim()) s.title = body.title.trim();
          if (typeof body.status === 'string') s.status = body.status;
          s.updatedAt = now;
          writeBrowserFallback(db);
          return makeSessionView(s, (db.messages[sid] ?? []).length, now);
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/sessions/${encodeURIComponent(sid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserFallback();
          db.sessions = db.sessions.filter((item) => item.id !== sid);
          delete db.messages[sid];
          writeBrowserFallback(db);
          return { deleted: true };
        },
      )) as unknown;
    }
  }

  // ---- Bots / Companions ----
  if (path === '/api/v1/bots' && method === 'GET') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/bots'),
      () => readBrowserFallback().bots,
    )) as unknown;
  }

  if ((path === '/api/v1/bots' || path === '/api/v1/bots/import') && method === 'POST') {
    const payload: Record<string, unknown> =
      path === '/api/v1/bots/import'
        ? (() => {
            const md = String(body.markdown ?? '').trim();
            const heading = md.match(/^#\s+(.+)$/m)?.[1]?.trim();
            return {
              name: heading || 'Imported Companion',
              rolePrompt: md.slice(0, 600),
              systemPrompt: md,
              defaultHarness: 'claude-code',
            };
          })()
        : body;
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/bots', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const bot: StoredBotRecord = {
          id: `lbot_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
          name: String(payload.name || 'Companion'),
          rolePrompt: (payload.rolePrompt as string | undefined) || null,
          systemPrompt: (payload.systemPrompt as string | undefined) || null,
          defaultHarness: String(payload.defaultHarness || 'claude-code'),
          defaultModel: (payload.defaultModel as string | undefined) || null,
          avatarEmoji: (payload.avatarEmoji as string | undefined) || null,
          version: 1,
          createdAt: now,
          updatedAt: now,
        };
        db.bots.unshift(bot);
        writeBrowserFallback(db);
        return bot;
      },
    )) as unknown;
  }

  const botIdMatch = path.match(/^\/api\/v1\/bots\/([^/]+)$/);
  if (botIdMatch) {
    const bid = decodeURIComponent(botIdMatch[1]);
    if (method === 'PUT') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/bots/${encodeURIComponent(bid)}`, {
            method: 'PUT',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const bot = db.bots.find((b) => b.id === bid);
          if (!bot) throw new Error('Companion not found');
          if (typeof body.name === 'string' && body.name.trim()) bot.name = body.name.trim();
          bot.rolePrompt = (body.rolePrompt as string | undefined) ?? bot.rolePrompt;
          bot.systemPrompt = (body.systemPrompt as string | undefined) ?? bot.systemPrompt;
          bot.defaultHarness = String(body.defaultHarness || bot.defaultHarness);
          bot.defaultModel = (body.defaultModel as string | undefined) ?? bot.defaultModel;
          bot.version += 1;
          bot.updatedAt = now;
          writeBrowserFallback(db);
          return bot;
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/bots/${encodeURIComponent(bid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserFallback();
          db.bots = db.bots.filter((b) => b.id !== bid);
          writeBrowserFallback(db);
          return undefined;
        },
      )) as unknown;
    }
  }

  // ---- Model Catalog, Custom BYOK Providers & Favorites ----
  if (path === '/api/v1/models/catalog' && method === 'GET') {
    return await buildOfflineCatalog();
  }

  if (path === '/api/v1/models/providers' && method === 'POST') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/providers', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const rawKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
        const prov: StoredProviderRecord = {
          id: `lprov_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
          name: String(body.name || 'Custom Provider'),
          protocolType: String(body.protocolType || 'openai-chat'),
          baseUrl: String(body.baseUrl || '').trim().replace(/\/+$/, ''),
          apiKey: rawKey || null,
          apiKeyMasked: maskKey(rawKey),
          modelsJson: String(body.modelsJson || '[]'),
          shareEnabled: Boolean(body.shareEnabled),
          enabled: body.enabled !== false,
          ownedByCaller: true,
          createdAt: now,
          updatedAt: now,
        };
        db.providers.push(prov);
        writeBrowserFallback(db);
        const { apiKey: _ak, ...pub } = prov;
        return pub;
      },
    )) as unknown;
  }

  const provIdMatch = path.match(/^\/api\/v1\/models\/providers\/([^/]+)(\/share)?$/);
  if (provIdMatch) {
    const pid = decodeURIComponent(provIdMatch[1]);
    if (provIdMatch[2] === '/share' && method === 'PUT') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/providers/${encodeURIComponent(pid)}`, {
            method: 'PUT',
            body: JSON.stringify({ name: '', baseUrl: '', shareEnabled: Boolean(body.shareEnabled) }),
          }),
        () => ({ ok: true }),
      )) as unknown;
    }
    if (method === 'PUT') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/providers/${encodeURIComponent(pid)}`, {
            method: 'PUT',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const prov = db.providers.find((p) => p.id === pid);
          if (!prov) throw new Error('Provider not found');
          if (typeof body.name === 'string' && body.name.trim()) prov.name = body.name.trim();
          if (typeof body.protocolType === 'string') prov.protocolType = body.protocolType;
          if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) {
            prov.baseUrl = body.baseUrl.trim().replace(/\/+$/, '');
          }
          if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
            prov.apiKey = body.apiKey.trim();
            prov.apiKeyMasked = maskKey(prov.apiKey);
          }
          if (typeof body.modelsJson === 'string') prov.modelsJson = body.modelsJson;
          if (typeof body.enabled === 'boolean') prov.enabled = body.enabled;
          prov.updatedAt = Date.now();
          writeBrowserFallback(db);
          const { apiKey: _ak, ...pub } = prov;
          return pub;
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(`/v1/local-store/providers/${encodeURIComponent(pid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserFallback();
          db.providers = db.providers.filter((p) => p.id !== pid);
          writeBrowserFallback(db);
          return { deleted: true };
        },
      )) as unknown;
    }
  }

  if (path === '/api/v1/models/favorites') {
    if (method === 'POST') {
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch('/v1/local-store/favorites', {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const fav: StoredFavoriteRecord = {
            id: `lfav_${Math.random().toString(36).slice(2, 10)}`,
            providerId: String(body.providerId || ''),
            modelId: String(body.modelId || ''),
            createdAt: Date.now(),
          };
          db.favorites.push(fav);
          writeBrowserFallback(db);
          return fav;
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      const providerId = url.searchParams.get('providerId') || '';
      const modelId = url.searchParams.get('modelId') || '';
      return (await withRuntimeOrBrowserFallback<unknown>(
        () =>
          runtimeStoreFetch(
            `/v1/local-store/favorites?providerId=${encodeURIComponent(providerId)}&modelId=${encodeURIComponent(modelId)}`,
            { method: 'DELETE' },
          ),
        () => {
          const db = readBrowserFallback();
          db.favorites = db.favorites.filter(
            (f) => !(f.providerId === providerId && f.modelId === modelId),
          );
          writeBrowserFallback(db);
          return { removed: true };
        },
      )) as unknown;
    }
  }

  // ---- Offline Stubs & Graceful Cloud-Optional Endpoints ----
  if (path === '/api/v1/models/subscriptions') return [];
  if (path === '/api/v1/models/usage/summary') {
    return {
      totalRequests: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCacheReadTokens: 0,
      totalCacheWriteTokens: 0,
      totalCostUsdMicros: 0,
    };
  }
  if (path === '/api/v1/billing/wallet') {
    return {
      accountId: 'local-offline',
      planTier: 'local',
      balanceUsdMicros: 0,
      monthlyGrantUsdMicros: 0,
      totalSpentUsdMicros: 0,
      totalRechargedUsdMicros: 0,
      updatedAt: Date.now(),
    };
  }
  if (path === '/api/v1/billing/ledger' || path === '/api/v1/billing/managed-models') {
    return [];
  }
  if (path === '/api/v1/skills' || path.startsWith('/api/v1/skills/')) return [];

  // ---- Memory ----
  if (path === '/api/v1/memory' && method === 'GET') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/memories'),
      () => readBrowserFallback().memories,
    )) as unknown;
  }
  if (path === '/api/v1/memory' && method === 'POST') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/memories', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const m: StoredMemoryRecord = {
          id: `lmem_${Math.random().toString(36).slice(2, 10)}`,
          scope: String(body.scope || 'workspace'),
          title: String(body.title || 'Note'),
          content: String(body.content || ''),
          tags: Array.isArray(body.tags) ? (body.tags as string[]) : [],
          createdAt: now,
          updatedAt: now,
        };
        db.memories.unshift(m);
        writeBrowserFallback(db);
        return m;
      },
    )) as unknown;
  }
  const memIdMatch = path.match(/^\/api\/v1\/memory\/([^/]+)$/);
  if (memIdMatch && method === 'DELETE') {
    const mid = decodeURIComponent(memIdMatch[1]);
    return (await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch(`/v1/local-store/memories/${encodeURIComponent(mid)}`, { method: 'DELETE' }),
      () => {
        const db = readBrowserFallback();
        db.memories = db.memories.filter((m) => m.id !== mid);
        writeBrowserFallback(db);
        return { deleted: true };
      },
    )) as unknown;
  }

  // ---- Goals ----
  if (path === '/api/v1/goals' && method === 'GET') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch('/v1/local-store/goals'),
      () => readBrowserFallback().goals,
    )) as unknown;
  }
  if (path === '/api/v1/goals' && method === 'POST') {
    return (await withRuntimeOrBrowserFallback<unknown>(
      () =>
        runtimeStoreFetch('/v1/local-store/goals', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const g: StoredGoalRecord = {
          id: `lgoal_${Math.random().toString(36).slice(2, 10)}`,
          title: String(body.title || 'Goal'),
          description: (body.description as string | undefined) || null,
          status: String(body.status || 'active'),
          progressPct: Number(body.progressPct ?? 0),
          createdAt: now,
          updatedAt: now,
        };
        db.goals.unshift(g);
        writeBrowserFallback(db);
        return g;
      },
    )) as unknown;
  }
  const goalIdMatch = path.match(/^\/api\/v1\/goals\/([^/]+)$/);
  if (goalIdMatch && method === 'DELETE') {
    const gid = decodeURIComponent(goalIdMatch[1]);
    return (await withRuntimeOrBrowserFallback<unknown>(
      () => runtimeStoreFetch(`/v1/local-store/goals/${encodeURIComponent(gid)}`, { method: 'DELETE' }),
      () => {
        const db = readBrowserFallback();
        db.goals = db.goals.filter((g) => g.id !== gid);
        writeBrowserFallback(db);
        return { deleted: true };
      },
    )) as unknown;
  }

  // ---- Preferences & i18n ----
  if (path === '/api/v1/preferences/regions') {
    return [
      { id: 'local', name: 'Local Device', description: 'Local Rust engine only' },
      { id: 'cn', name: 'China Mainland', description: 'Connect remote backend in Settings' },
      { id: 'global', name: 'Global', description: 'Connect remote backend in Settings' },
    ];
  }
  if (path === '/api/v1/preferences') {
    const db = readBrowserFallback();
    const current = db.prefs ?? {
      region: 'local',
      titleModel: 'auto',
      compactionModel: 'auto',
      memoryModel: 'auto',
      utilityModel: 'auto',
      contextCompactThresholdPct: 75,
    };
    if (method === 'PUT') {
      const updated = {
        region: String(body.region ?? current.region),
        titleModel: String(body.titleModel ?? current.titleModel),
        compactionModel: String(body.compactionModel ?? current.compactionModel),
        memoryModel: String(body.memoryModel ?? current.memoryModel),
        utilityModel: String(body.utilityModel ?? current.utilityModel),
        contextCompactThresholdPct: Number(
          body.contextCompactThresholdPct ?? current.contextCompactThresholdPct,
        ),
      };
      db.prefs = updated;
      writeBrowserFallback(db);
      return { region: updated.region, auxiliaryModels: updated };
    }
    return { region: current.region, auxiliaryModels: current };
  }
  if (path === '/api/v1/appearance/preferences') {
    return { ok: true, locale: 'en' };
  }
  if (path === '/api/v1/i18n/messages') {
    return { messages: {} };
  }

  // ---- IM Hub & Gateway (via Rust agent-runtime local store + HTTP/AppleScript gateway) ----
  if (path === '/api/v1/im/platforms' && method === 'GET') {
    return (await withRuntimeOrBrowserFallback(
      () => runtimeStoreFetch('/v1/local-store/im/platforms'),
      () => OFFLINE_IM_PLATFORMS,
    )) as unknown;
  }
  if (path === '/api/v1/im/defaults') {
    if (method === 'PUT' || method === 'POST') {
      return (await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch('/v1/local-store/im/defaults', {
            method: 'PUT',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const current = db.imDefaults ?? {
            defaultBotId: null,
            defaultWorkingDir: null,
            groupPolicy: 'mention_only',
            autoChunk: true,
          };
          const updated: StoredImDefaultsRecord = {
            defaultBotId:
              body.defaultBotId === undefined
                ? current.defaultBotId
                : body.defaultBotId
                  ? String(body.defaultBotId)
                  : null,
            defaultWorkingDir:
              body.defaultWorkingDir === undefined
                ? current.defaultWorkingDir
                : body.defaultWorkingDir
                  ? String(body.defaultWorkingDir)
                  : null,
            groupPolicy: String(body.groupPolicy ?? current.groupPolicy),
            autoChunk:
              body.autoChunk === undefined ? current.autoChunk : Boolean(body.autoChunk),
          };
          db.imDefaults = updated;
          writeBrowserFallback(db);
          return updated;
        },
      )) as unknown;
    }
    return (await withRuntimeOrBrowserFallback(
      () => runtimeStoreFetch('/v1/local-store/im/defaults'),
      () =>
        readBrowserFallback().imDefaults ?? {
          defaultBotId: null,
          defaultWorkingDir: null,
          groupPolicy: 'mention_only',
          autoChunk: true,
        },
    )) as unknown;
  }
  if (path === '/api/v1/im/bindings') {
    if (method === 'GET') {
      return (await withRuntimeOrBrowserFallback(
        () => runtimeStoreFetch('/v1/local-store/im/bindings'),
        () =>
          (readBrowserFallback().imBindings ?? []).map(({ credentialsSecret: _sec, ...pub }) => pub),
      )) as unknown;
    }
    if (method === 'POST') {
      return (await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch('/v1/local-store/im/bindings', {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const secret = body.credentials ? String(body.credentials).trim() : '';
          const defaults = db.imDefaults ?? {
            defaultBotId: null,
            defaultWorkingDir: null,
            groupPolicy: 'mention_only',
            autoChunk: true,
          };
          const created: StoredImBindingRecord = {
            id: `imb_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            accountId: 'local-device',
            platform: String(body.platform ?? 'feishu').trim().toLowerCase(),
            externalChannelId: String(body.externalChannelId ?? '').trim(),
            sessionId: body.sessionId ? String(body.sessionId) : `im_sess_${now.toString(36)}`,
            botId: body.botId ? String(body.botId) : defaults.defaultBotId,
            workingDir: body.workingDir ? String(body.workingDir) : defaults.defaultWorkingDir,
            groupPolicy: String(body.groupPolicy ?? defaults.groupPolicy),
            credentialsMasked: maskKey(secret),
            credentialsSecret: secret || null,
            syncCursor: null,
            enabled: true,
            createdAt: now,
            updatedAt: now,
          };
          db.imBindings = [created, ...(db.imBindings ?? [])];
          writeBrowserFallback(db);
          const { credentialsSecret: _sec, ...pub } = created;
          return pub;
        },
      )) as unknown;
    }
  }
  const imBindingMatch = path.match(/^\/api\/v1\/im\/bindings\/([^/]+)$/);
  if (imBindingMatch) {
    const bid = decodeURIComponent(imBindingMatch[1]);
    if (method === 'PATCH') {
      return (await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const list = db.imBindings ?? [];
          const idx = list.findIndex((b) => b.id === bid);
          if (idx < 0) throw new Error('IM binding not found');
          const cur = list[idx];
          const nextSecret =
            body.credentials === undefined
              ? cur.credentialsSecret
              : body.credentials
                ? String(body.credentials).trim()
                : null;
          const updated: StoredImBindingRecord = {
            ...cur,
            botId:
              body.botId === undefined ? cur.botId : body.botId ? String(body.botId) : null,
            workingDir:
              body.workingDir === undefined
                ? cur.workingDir
                : body.workingDir
                  ? String(body.workingDir)
                  : null,
            groupPolicy: body.groupPolicy ? String(body.groupPolicy) : cur.groupPolicy,
            enabled: body.enabled === undefined ? cur.enabled : Boolean(body.enabled),
            credentialsSecret: nextSecret,
            credentialsMasked: maskKey(nextSecret),
            updatedAt: Date.now(),
          };
          list[idx] = updated;
          db.imBindings = list;
          writeBrowserFallback(db);
          const { credentialsSecret: _sec, ...pub } = updated;
          return pub;
        },
      )) as unknown;
    }
    if (method === 'DELETE') {
      return (await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserFallback();
          db.imBindings = (db.imBindings ?? []).filter((b) => b.id !== bid);
          if (db.imMessages) delete db.imMessages[bid];
          writeBrowserFallback(db);
          return { deleted: true };
        },
      )) as unknown;
    }
  }
  const imTestMatch = path.match(/^\/api\/v1\/im\/bindings\/([^/]+)\/test$/);
  if (imTestMatch && method === 'POST') {
    const bid = decodeURIComponent(imTestMatch[1]);
    return (await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}/test`, {
          method: 'POST',
        }),
      () => ({
        ok: true,
        mode: 'simulated',
        detail: 'Local Rust daemon offline; browser fallback simulated test passed',
      }),
    )) as unknown;
  }
  const imOutboundMatch = path.match(/^\/api\/v1\/im\/bindings\/([^/]+)\/outbound$/);
  if (imOutboundMatch && method === 'POST') {
    const bid = decodeURIComponent(imOutboundMatch[1]);
    return (await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}/outbound`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const msg: StoredImMessageRecord = {
          id: `imm_${now.toString(36)}`,
          bindingId: bid,
          direction: 'outbound',
          externalMessageId: `sim_${now.toString(36)}`,
          senderId: String(body.senderId ?? 'mateone'),
          contentText: String(body.text ?? ''),
          status: 'simulated',
          createdAt: now,
        };
        const map = db.imMessages ?? {};
        map[bid] = [...(map[bid] ?? []), msg];
        db.imMessages = map;
        writeBrowserFallback(db);
        return [msg];
      },
    )) as unknown;
  }
  const imInboundMatch = path.match(/^\/api\/v1\/im\/bindings\/([^/]+)\/inbound$/);
  if (imInboundMatch && method === 'POST') {
    const bid = decodeURIComponent(imInboundMatch[1]);
    return (await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}/inbound`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const msg: StoredImMessageRecord = {
          id: `imm_${now.toString(36)}`,
          bindingId: bid,
          direction: 'inbound',
          externalMessageId: String(body.externalMessageId ?? `in_${now.toString(36)}`),
          senderId: String(body.senderId ?? 'im-user'),
          contentText: String(body.text ?? body.contentText ?? ''),
          status: 'received',
          createdAt: now,
        };
        const map = db.imMessages ?? {};
        map[bid] = [...(map[bid] ?? []), msg];
        db.imMessages = map;
        writeBrowserFallback(db);
        return msg;
      },
    )) as unknown;
  }
  const imMessagesMatch = path.match(/^\/api\/v1\/im\/bindings\/([^/]+)\/messages$/);
  if (imMessagesMatch && method === 'GET') {
    const bid = decodeURIComponent(imMessagesMatch[1]);
    return (await withRuntimeOrBrowserFallback(
      () => runtimeStoreFetch(`/v1/local-store/im/bindings/${encodeURIComponent(bid)}/messages`),
      () => readBrowserFallback().imMessages?.[bid] ?? [],
    )) as unknown;
  }

  // ---- Local Offline Workflow DAG Engine ----
  if (path === '/api/v1/workflows') {
    const db = ensureLocalWorkflowsSeeded(readBrowserFallback());
    if (method === 'GET') {
      return db.workflows ?? [];
    }
    if (method === 'POST') {
      const wfName = String(body.name ?? '').trim();
      const defJson = String(body.definitionJson ?? '').trim();
      if (!wfName || !defJson) {
        throw new Error('Workflow name and definitionJson are required');
      }
      computeLocalDagWaves(defJson);
      const now = Date.now();
      const created: StoredWorkflowDagRecord = {
        id: `wf_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        tenantId: null,
        accountId: 'local-device',
        name: wfName,
        description: body.description ? String(body.description).trim() : null,
        definitionJson: defJson,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      db.workflows = [created, ...(db.workflows ?? [])];
      writeBrowserFallback(db);
      return created;
    }
  }

  const wfDeleteMatch = path.match(/^\/api\/v1\/workflows\/([^/]+)$/);
  if (wfDeleteMatch && method === 'DELETE') {
    const wfId = decodeURIComponent(wfDeleteMatch[1]);
    const db = ensureLocalWorkflowsSeeded(readBrowserFallback());
    db.workflows = (db.workflows ?? []).filter((d) => d.id !== wfId);
    db.workflowRuns = (db.workflowRuns ?? []).filter((r) => r.dagId !== wfId);
    writeBrowserFallback(db);
    return { deleted: true };
  }

  const wfRunsMatch = path.match(/^\/api\/v1\/workflows\/([^/]+)\/runs$/);
  if (wfRunsMatch) {
    const wfId = decodeURIComponent(wfRunsMatch[1]);
    const db = ensureLocalWorkflowsSeeded(readBrowserFallback());
    if (method === 'GET') {
      return (db.workflowRuns ?? [])
        .filter((r) => r.dagId === wfId)
        .sort((a, b) => b.createdAt - a.createdAt);
    }
    if (method === 'POST') {
      const dag = (db.workflows ?? []).find((d) => d.id === wfId);
      if (!dag) throw new Error(`Workflow DAG not found: ${wfId}`);
      const { nodes, waves } = computeLocalDagWaves(dag.definitionJson);
      const nodeStates: Record<string, string> = {};
      for (const n of nodes) {
        nodeStates[n.id] = 'PENDING';
      }
      const runStatus = advanceLocalWorkflowWaves(waves, nodes, nodeStates);
      const now = Date.now();
      const run: StoredWorkflowRunRecord = {
        id: `run_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        dagId: dag.id,
        status: runStatus,
        nodeStatesJson: JSON.stringify(nodeStates),
        createdAt: now,
        finishedAt: runStatus === 'COMPLETED' ? now : null,
      };
      db.workflowRuns = [run, ...(db.workflowRuns ?? [])];
      writeBrowserFallback(db);
      return { run, waves, nodeStates };
    }
  }

  const wfGetRunMatch = path.match(/^\/api\/v1\/workflows\/runs\/([^/]+)$/);
  if (wfGetRunMatch && method === 'GET') {
    const runId = decodeURIComponent(wfGetRunMatch[1]);
    const db = ensureLocalWorkflowsSeeded(readBrowserFallback());
    const run = (db.workflowRuns ?? []).find((r) => r.id === runId);
    if (!run) throw new Error(`Workflow run not found: ${runId}`);
    const dag = (db.workflows ?? []).find((d) => d.id === run.dagId);
    if (!dag) throw new Error(`Workflow DAG not found: ${run.dagId}`);
    const { waves } = computeLocalDagWaves(dag.definitionJson);
    const nodeStates = JSON.parse(run.nodeStatesJson || '{}') as Record<string, string>;
    return { run, waves, nodeStates };
  }

  const wfApproveMatch = path.match(
    /^\/api\/v1\/workflows\/runs\/([^/]+)\/nodes\/([^/]+)\/approve$/,
  );
  if (wfApproveMatch && method === 'POST') {
    const runId = decodeURIComponent(wfApproveMatch[1]);
    const nodeId = decodeURIComponent(wfApproveMatch[2]);
    const db = ensureLocalWorkflowsSeeded(readBrowserFallback());
    const runs = db.workflowRuns ?? [];
    const idx = runs.findIndex((r) => r.id === runId);
    if (idx < 0) throw new Error(`Workflow run not found: ${runId}`);
    const run = runs[idx];
    const dag = (db.workflows ?? []).find((d) => d.id === run.dagId);
    if (!dag) throw new Error(`Workflow DAG not found: ${run.dagId}`);
    const { nodes, waves } = computeLocalDagWaves(dag.definitionJson);
    const nodeStates = JSON.parse(run.nodeStatesJson || '{}') as Record<string, string>;
    if (nodeStates[nodeId] !== 'WAITING_APPROVAL') {
      throw new Error(`Node is not awaiting approval: ${nodeId}`);
    }
    const approved = body.approved === undefined ? true : Boolean(body.approved);
    let nextStatus: string;
    if (approved) {
      nodeStates[nodeId] = 'COMPLETED';
      nextStatus = advanceLocalWorkflowWaves(waves, nodes, nodeStates);
    } else {
      nodeStates[nodeId] = 'REJECTED';
      nextStatus = 'REJECTED';
    }
    const now = Date.now();
    const updatedRun: StoredWorkflowRunRecord = {
      ...run,
      status: nextStatus,
      nodeStatesJson: JSON.stringify(nodeStates),
      finishedAt: nextStatus === 'COMPLETED' || nextStatus === 'REJECTED' ? now : null,
    };
    runs[idx] = updatedRun;
    db.workflowRuns = runs;
    writeBrowserFallback(db);
    return { run: updatedRun, waves, nodeStates };
  }

  // ---- Explicit Cloud-Only Endpoints ----
  throw new Error(
    `Offline Local Mode: connect a remote Java backend in Settings → Backend & Local Runtime to use ${path}.`,
  );
}
