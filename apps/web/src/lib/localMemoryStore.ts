import { getConnectionConfig, isTauriDesktop, resolveBackendUrl } from './connection';
import {
  readBrowserFallback,
  RUNTIME_TIMEOUT_MS,
  writeBrowserFallback,
  type StoredMemoryRecord,
} from './localWorkspaceTypes';

export type MemoryEntityType =
  | 'note'
  | 'ssh_host'
  | 'database'
  | 'repo_module'
  | 'api_service'
  | 'runbook'
  | 'incident'
  | 'episode';

export interface MemoryEntry {
  id: string;
  accountId: string;
  scope: string;
  scopeId: string | null;
  category: string;
  title: string;
  summary: string;
  content: string;
  tagsJson: string | null;
  tags: string[];
  importance: number;
  pinned: boolean;
  sourceSessionId: string | null;
  accessCount: number;
  lastAccessedAt: number | null;
  createdAt: number;
  updatedAt: number;
  entityType?: MemoryEntityType | string;
  entityRef?: string;
  vaultPath?: string;
  status?: 'active' | 'pending_review' | 'superseded' | 'archived' | string;
  confidence?: number;
  verifiedCount?: number;
  injectedCount?: number;
  helpedCount?: number;
  halfLifeDays?: number;
  supersedesId?: string | null;
  savedRecently?: Array<{ id: string; scope: string; title: string; updatedAt: number }>;
  budgetWarning?: string | null;
}

export interface ScoredMemory {
  entry: MemoryEntry;
  score: number;
  snippet?: string;
  matchType?: string;
}

export interface MemoryStats {
  engine: string;
  dbPath: string;
  dbSizeBytes: number;
  journalMode: string;
  ftsEnabled: boolean;
  totalEntries: number;
  edgeCount: number;
  byScope: Record<string, number>;
  indexBytes: number;
  indexSoftLimitBytes: number;
  indexHardLimitBytes: number;
  budgetStatus: string;
  vaultDir?: string;
  vaultFileCount?: number;
  pendingReviewCount?: number;
  storageSource?: 'sqlite' | 'cloud' | 'browser';
}

export interface VaultSyncReport {
  vaultDir: string;
  exportedFiles: number;
  importedFiles: number;
  updatedFromVault: number;
  wikilinksSynced: number;
  sshEntitiesSynced: number;
  dbEntitiesSynced: number;
  autoEvolved: number;
  dlpRedactions: number;
}

export interface VaultGraphNode {
  id: string;
  title: string;
  entityType: string;
  entityRef: string;
  scope: string;
  status: string;
  vaultPath: string;
  pinned: boolean;
  confidence: number;
  verifiedCount: number;
  actrActivation: number;
  betaUtility: number;
  pprScore: number;
}

export interface VaultGraphResponse {
  nodes: VaultGraphNode[];
  edges: MemoryEdge[];
  seedId?: string | null;
}

export interface HybridRetrieveInput {
  query: string;
  seedIds?: string[];
  entityRefs?: string[];
  scope?: string;
  scopeId?: string;
  budgetBytes?: number;
  mmrLambda?: number;
  limit?: number;
}

export interface HybridRetrieveHit {
  entry: MemoryEntry;
  bm25Score: number;
  semanticScore: number;
  pprScore: number;
  actrActivation: number;
  betaUtility: number;
  totalScore: number;
  tier: 'L1' | 'L0' | 'dropped' | string;
  estimatedBytes: number;
  snippet: string;
}

export interface HybridRetrieveResponse {
  hits: HybridRetrieveHit[];
  packedL1Count: number;
  packedL0Count: number;
  droppedCount: number;
  usedBytes: number;
  budgetBytes: number;
  contextMarkdown: string;
}

export interface EvolveEntityInput {
  entityType: string;
  entityRef: string;
  title: string;
  summary?: string;
  content: string;
  tags?: string[];
  scope?: string;
  scopeId?: string;
  riskLevel?: 'low' | 'high';
  lowRiskUpdates?: Record<string, string>;
  sourceSessionId?: string;
  linkedEntities?: string[];
}

export interface EvolveEntityResult {
  action: 'created' | 'auto_evolved' | 'reinforced' | 'queued_review' | string;
  entry: MemoryEntry;
  targetId?: string | null;
  dlpRedactions: number;
}

export interface MemoryScopeInfo {
  scope: string;
  scopeId: string | null;
  label: string;
  count: number;
  updatedAt: number;
}

export interface MemoryIndexSnapshot {
  markdown: string;
  bytes: number;
  softLimitBytes: number;
  hardLimitBytes: number;
  status: string;
  entryCount: number;
}

export interface MemoryEdge {
  id: string;
  sourceId: string;
  targetId: string;
  relation: string;
  weight: number;
  createdAt: number;
}

export interface ConsolidationResult {
  scanned: number;
  mergedRemoved: number;
  remaining: number;
}

export interface CreateMemoryPayload {
  scope: string;
  scopeId?: string;
  category?: string;
  title: string;
  content: string;
  summary?: string;
  tags?: string[];
  importance?: number;
  pinned?: boolean;
  sourceSessionId?: string;
  entityType?: string;
  entityRef?: string;
  status?: string;
  confidence?: number;
  halfLifeDays?: number;
  supersedesId?: string;
}

export interface UpdateMemoryPayload {
  scope?: string;
  scopeId?: string;
  category?: string;
  title?: string;
  content?: string;
  summary?: string;
  tags?: string[];
  importance?: number;
  pinned?: boolean;
  expectedUpdatedAt?: number;
  entityType?: string;
  entityRef?: string;
  status?: string;
  confidence?: number;
  halfLifeDays?: number;
  supersedesId?: string;
}

export class MemoryConflictError extends Error {
  readonly current: MemoryEntry;
  constructor(message: string, current: MemoryEntry) {
    super(message);
    this.name = 'MemoryConflictError';
    this.current = current;
  }
}

class MemoryHttpAppError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function isLocalOnlyMode(): boolean {
  const cfg = getConnectionConfig();
  return cfg.mode === 'local' || (isTauriDesktop() && !cfg.backendUrl.trim());
}

async function runtimeMemoryFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const cfg = getConnectionConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(RUNTIME_TIMEOUT_MS, 3500));
  try {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(`${cfg.localRuntimeUrl}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    const text = await res.text();
    const parsed = text.trim() ? (JSON.parse(text) as Record<string, unknown>) : null;
    if (res.status === 409 && parsed?.current) {
      throw new MemoryConflictError(
        String(parsed.message || 'Memory entry was modified elsewhere'),
        normalizeEntry(parsed.current),
      );
    }
    if (!res.ok) {
      throw new MemoryHttpAppError(
        res.status,
        String(parsed?.error || parsed?.message || `SQLite memory error (${res.status})`),
      );
    }
    return parsed as T;
  } finally {
    clearTimeout(timer);
  }
}

async function cloudMemoryFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  try {
    const token = localStorage.getItem('mateone.accessToken');
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  } catch {
    // ignore storage restriction
  }
  const res = await fetch(resolveBackendUrl(path), { ...init, headers });
  const env = (await res.json()) as { success?: boolean; message?: string; data?: T };
  if (!res.ok || !env?.success) {
    throw new Error(env?.message || `Memory request failed (${res.status})`);
  }
  return env.data as T;
}

function normalizeEntry(raw: unknown): MemoryEntry {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const content = String(r.content ?? '');
  let tags: string[] = Array.isArray(r.tags) ? r.tags.map((t) => String(t)) : [];
  if (tags.length === 0 && typeof r.tagsJson === 'string' && r.tagsJson.trim()) {
    try {
      const parsed = JSON.parse(r.tagsJson);
      if (Array.isArray(parsed)) tags = parsed.map((t) => String(t));
    } catch {
      // ignore invalid tagsJson
    }
  }
  return {
    id: String(r.id ?? ''),
    accountId: String(r.accountId ?? 'local'),
    scope: String(r.scope ?? 'project'),
    scopeId: r.scopeId ? String(r.scopeId) : null,
    category: String(r.category ?? 'general'),
    title: String(r.title ?? ''),
    summary: String(r.summary ?? content.replace(/\s+/g, ' ').slice(0, 140)),
    content,
    tagsJson: r.tagsJson ? String(r.tagsJson) : JSON.stringify(tags),
    tags,
    importance: Number(r.importance ?? 6),
    pinned: Boolean(r.pinned),
    sourceSessionId: r.sourceSessionId ? String(r.sourceSessionId) : null,
    accessCount: Number(r.accessCount ?? 0),
    lastAccessedAt: r.lastAccessedAt != null ? Number(r.lastAccessedAt) : null,
    createdAt: Number(r.createdAt ?? Date.now()),
    updatedAt: Number(r.updatedAt ?? Date.now()),
    entityType: r.entityType ? String(r.entityType) : 'note',
    entityRef: r.entityRef ? String(r.entityRef) : '',
    vaultPath: r.vaultPath ? String(r.vaultPath) : '',
    status: r.status ? String(r.status) : 'active',
    confidence: r.confidence != null ? Number(r.confidence) : 0.8,
    verifiedCount: r.verifiedCount != null ? Number(r.verifiedCount) : 0,
    injectedCount: r.injectedCount != null ? Number(r.injectedCount) : 0,
    helpedCount: r.helpedCount != null ? Number(r.helpedCount) : 0,
    halfLifeDays: r.halfLifeDays != null ? Number(r.halfLifeDays) : 30,
    supersedesId: r.supersedesId ? String(r.supersedesId) : null,
    savedRecently: Array.isArray(r.savedRecently)
      ? (r.savedRecently as MemoryEntry['savedRecently'])
      : undefined,
    budgetWarning: r.budgetWarning ? String(r.budgetWarning) : null,
  };
}

function fromBrowserRecord(m: StoredMemoryRecord): MemoryEntry {
  return normalizeEntry(m);
}

async function withSqliteFallback<T>(
  sqliteFn: () => Promise<T>,
  cloudFn: () => Promise<T>,
  browserFn: () => T,
): Promise<T> {
  try {
    return await sqliteFn();
  } catch (err) {
    if (err instanceof MemoryConflictError || err instanceof MemoryHttpAppError) {
      throw err;
    }
    if (!isLocalOnlyMode()) {
      try {
        return await cloudFn();
      } catch {
        // fall through to browser fallback
      }
    }
    return browserFn();
  }
}

export const memoryApi = {
  async list(scope?: string, scopeId?: string): Promise<MemoryEntry[]> {
    const qs = new URLSearchParams();
    if (scope && scope !== 'all') qs.set('scope', scope);
    if (scopeId?.trim()) qs.set('scopeId', scopeId.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return withSqliteFallback(
      async () => (await runtimeMemoryFetch<unknown[]>(`/v1/memory${suffix}`)).map(normalizeEntry),
      async () => (await cloudMemoryFetch<unknown[]>(`/api/v1/memory${suffix}`)).map(normalizeEntry),
      () => {
        const list = readBrowserFallback().memories.map(fromBrowserRecord);
        return scope && scope !== 'all' ? list.filter((m) => m.scope === scope) : list;
      },
    );
  },

  async create(payload: CreateMemoryPayload): Promise<MemoryEntry> {
    return withSqliteFallback(
      async () =>
        normalizeEntry(
          await runtimeMemoryFetch<unknown>('/v1/memory', {
            method: 'POST',
            body: JSON.stringify(payload),
          }),
        ),
      async () =>
        normalizeEntry(
          await cloudMemoryFetch<unknown>('/api/v1/memory', {
            method: 'POST',
            body: JSON.stringify(payload),
          }),
        ),
      () => {
        const db = readBrowserFallback();
        const now = Date.now();
        const rec: StoredMemoryRecord = {
          id: `lmem_${Math.random().toString(36).slice(2, 10)}`,
          scope: payload.scope || 'project',
          title: payload.title,
          content: payload.content,
          tags: payload.tags ?? [],
          createdAt: now,
          updatedAt: now,
        };
        db.memories.unshift(rec);
        writeBrowserFallback(db);
        return fromBrowserRecord(rec);
      },
    );
  },

  async update(id: string, payload: UpdateMemoryPayload): Promise<MemoryEntry> {
    return withSqliteFallback(
      async () =>
        normalizeEntry(
          await runtimeMemoryFetch<unknown>(`/v1/memory/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          }),
        ),
      async () =>
        normalizeEntry(
          await cloudMemoryFetch<unknown>(`/api/v1/memory/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          }),
        ),
      () => {
        const db = readBrowserFallback();
        const idx = db.memories.findIndex((m) => m.id === id);
        if (idx < 0) throw new Error('Memory entry not found');
        const cur = db.memories[idx];
        const next: StoredMemoryRecord = {
          ...cur,
          scope: payload.scope ?? cur.scope,
          title: payload.title ?? cur.title,
          content: payload.content ?? cur.content,
          tags: payload.tags ?? cur.tags,
          updatedAt: Date.now(),
        };
        db.memories[idx] = next;
        writeBrowserFallback(db);
        return fromBrowserRecord(next);
      },
    );
  },

  async remove(id: string): Promise<void> {
    await withSqliteFallback(
      async () => runtimeMemoryFetch(`/v1/memory/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      async () => cloudMemoryFetch(`/api/v1/memory/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      () => {
        const db = readBrowserFallback();
        db.memories = db.memories.filter((m) => m.id !== id);
        writeBrowserFallback(db);
        return { deleted: true };
      },
    );
  },

  async search(query: string, scope?: string, limit = 20): Promise<ScoredMemory[]> {
    const qs = new URLSearchParams({ q: query.trim(), limit: String(limit) });
    if (scope && scope !== 'all') qs.set('scope', scope);
    return withSqliteFallback(
      async () => {
        const hits = await runtimeMemoryFetch<Array<{ entry: unknown; score: number; snippet?: string; matchType?: string }>>(
          `/v1/memory/search?${qs.toString()}`,
        );
        return hits.map((h) => ({
          entry: normalizeEntry(h.entry),
          score: h.score,
          snippet: h.snippet,
          matchType: h.matchType,
        }));
      },
      async () => {
        const hits = await cloudMemoryFetch<Array<{ entry: unknown; score: number }>>(
          `/api/v1/memory/search?${qs.toString()}`,
        );
        return hits.map((h) => ({ entry: normalizeEntry(h.entry), score: h.score }));
      },
      () => {
        const q = query.trim().toLowerCase();
        return readBrowserFallback()
          .memories.filter(
            (m) =>
              (!scope || scope === 'all' || m.scope === scope) &&
              (m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q)),
          )
          .map((m) => ({ entry: fromBrowserRecord(m), score: 0.75, matchType: 'browser' }));
      },
    );
  },

  async consolidate(scope?: string): Promise<ConsolidationResult> {
    const qs = scope && scope !== 'all' ? `?scope=${encodeURIComponent(scope)}` : '';
    return withSqliteFallback(
      () => runtimeMemoryFetch<ConsolidationResult>(`/v1/memory/consolidate${qs}`, { method: 'POST' }),
      () => cloudMemoryFetch<ConsolidationResult>(`/api/v1/memory/consolidate${qs}`, { method: 'POST' }),
      () => {
        const list = readBrowserFallback().memories;
        return { scanned: list.length, mergedRemoved: 0, remaining: list.length };
      },
    );
  },

  async exportMarkdown(scope?: string): Promise<string> {
    const qs = scope && scope !== 'all' ? `?scope=${encodeURIComponent(scope)}` : '';
    return withSqliteFallback(
      () => runtimeMemoryFetch<string>(`/v1/memory/export${qs}`),
      () => cloudMemoryFetch<string>(`/api/v1/memory/export${qs}`),
      () =>
        readBrowserFallback()
          .memories.map((m) => `## [${m.scope}] ${m.title}\n\n${m.content}`)
          .join('\n\n'),
    );
  },

  async importMarkdown(scope: string, markdown: string): Promise<MemoryEntry[]> {
    return withSqliteFallback(
      async () =>
        (
          await runtimeMemoryFetch<unknown[]>('/v1/memory/import', {
            method: 'POST',
            body: JSON.stringify({ scope, markdown }),
          })
        ).map(normalizeEntry),
      async () =>
        (
          await cloudMemoryFetch<unknown[]>('/api/v1/memory/import', {
            method: 'POST',
            body: JSON.stringify({ scope, markdown }),
          })
        ).map(normalizeEntry),
      () => [],
    );
  },

  async getStats(): Promise<MemoryStats> {
    return withSqliteFallback<MemoryStats>(
      async () => ({
        ...(await runtimeMemoryFetch<MemoryStats>('/v1/memory/stats')),
        storageSource: 'sqlite' as const,
      }),
      async () => {
        const list = await cloudMemoryFetch<unknown[]>('/api/v1/memory');
        return {
          engine: 'cloud-postgres',
          dbPath: 'Cloud Control Plane',
          dbSizeBytes: 0,
          journalMode: 'CLOUD',
          ftsEnabled: false,
          totalEntries: list.length,
          edgeCount: 0,
          byScope: {},
          indexBytes: 0,
          indexSoftLimitBytes: 4096,
          indexHardLimitBytes: 12288,
          budgetStatus: 'ok',
          storageSource: 'cloud' as const,
        };
      },
      () => ({
        engine: 'browser-localstorage',
        dbPath: 'localStorage',
        dbSizeBytes: 0,
        journalMode: 'MEMORY',
        ftsEnabled: false,
        totalEntries: readBrowserFallback().memories.length,
        edgeCount: 0,
        byScope: {},
        indexBytes: 0,
        indexSoftLimitBytes: 4096,
        indexHardLimitBytes: 12288,
        budgetStatus: 'ok',
        storageSource: 'browser' as const,
      }),
    );
  },

  async getIndexSnapshot(scopeId?: string): Promise<MemoryIndexSnapshot> {
    const qs = scopeId?.trim() ? `?scopeId=${encodeURIComponent(scopeId.trim())}` : '';
    return withSqliteFallback(
      () => runtimeMemoryFetch<MemoryIndexSnapshot>(`/v1/memory/index${qs}`),
      async () => ({
        markdown: '# MEMORY.md\n\n_(Index preview available in SQLite local mode)_',
        bytes: 0,
        softLimitBytes: 4096,
        hardLimitBytes: 12288,
        status: 'ok',
        entryCount: 0,
      }),
      () => ({
        markdown: '# MEMORY.md\n',
        bytes: 12,
        softLimitBytes: 4096,
        hardLimitBytes: 12288,
        status: 'ok',
        entryCount: 0,
      }),
    );
  },

  async getScopes(): Promise<MemoryScopeInfo[]> {
    return withSqliteFallback(
      () => runtimeMemoryFetch<MemoryScopeInfo[]>('/v1/memory/scopes'),
      async () => [],
      () => [],
    );
  },

  async promoteToOrg(id: string, scopeId = 'org-default'): Promise<MemoryEntry> {
    return withSqliteFallback(
      async () =>
        normalizeEntry(
          await runtimeMemoryFetch<unknown>(`/v1/memory/${encodeURIComponent(id)}/promote`, {
            method: 'POST',
            body: JSON.stringify({ scopeId }),
          }),
        ),
      async () => {
        const list = await cloudMemoryFetch<unknown[]>('/api/v1/memory');
        const found = list.map(normalizeEntry).find((m) => m.id === id);
        if (!found) throw new Error(`Memory not found: ${id}`);
        return found;
      },
      () => {
        const fb = readBrowserFallback();
        const found = fb.memories.find((m) => m.id === id);
        if (!found) throw new Error(`Memory not found: ${id}`);
        if (found.scope === 'organization') return fromBrowserRecord(found);
        const now = Date.now();
        const promoted = {
          ...found,
          id: `mem_${now.toString(36)}`,
          scope: 'organization',
          tags: Array.from(new Set([...(found.tags ?? []), 'shared-org'])),
          updatedAt: now,
        };
        writeBrowserFallback({ ...fb, memories: [promoted, ...fb.memories] });
        return fromBrowserRecord(promoted);
      },
    );
  },

  async syncOrgMemories(
    items: Array<{
      id?: string;
      scopeId?: string;
      category?: string;
      title: string;
      content: string;
      tags?: string[];
      importance?: number;
      pinned?: boolean;
    }>,
  ): Promise<{ imported: number; skippedExisting: number; totalOrg: number }> {
    return withSqliteFallback(
      () =>
        runtimeMemoryFetch<{ imported: number; skippedExisting: number; totalOrg: number }>(
          '/v1/memory/sync-org',
          {
            method: 'POST',
            body: JSON.stringify({
              items: items.map((item) => ({
                scope: 'organization',
                scopeId: item.scopeId || 'org-default',
                category: item.category || 'project_rule',
                title: item.title,
                content: item.content,
                tags: item.tags ?? ['shared-org'],
                importance: item.importance ?? 8,
                pinned: item.pinned ?? true,
              })),
            }),
          },
        ),
      async () => ({ imported: 0, skippedExisting: items.length, totalOrg: items.length }),
      () => {
        const fb = readBrowserFallback();
        let imported = 0;
        let skippedExisting = 0;
        const next = [...fb.memories];
        for (const item of items) {
          const exists = next.some(
            (m) =>
              m.scope === 'organization' &&
              m.title.toLowerCase() === item.title.toLowerCase() &&
              m.content.toLowerCase() === item.content.toLowerCase(),
          );
          if (exists) {
            skippedExisting += 1;
            continue;
          }
          const now = Date.now();
          next.unshift({
            id: item.id || `mem_org_${now.toString(36)}_${imported}`,
            scope: 'organization',
            title: item.title,
            content: item.content,
            tags: item.tags ?? ['shared-org'],
            createdAt: now,
            updatedAt: now,
          });
          imported += 1;
        }
        writeBrowserFallback({ ...fb, memories: next });
        return {
          imported,
          skippedExisting,
          totalOrg: next.filter((m) => m.scope === 'organization').length,
        };
      },
    );
  },

  async syncVault(includeEntities = true): Promise<VaultSyncReport> {
    return withSqliteFallback(
      () =>
        runtimeMemoryFetch<VaultSyncReport>('/v1/memory/vault/sync', {
          method: 'POST',
          body: JSON.stringify({ includeEntities }),
        }),
      async () => ({
        vaultDir: '~/.mateone/vault',
        exportedFiles: 0,
        importedFiles: 0,
        updatedFromVault: 0,
        wikilinksSynced: 0,
        sshEntitiesSynced: 0,
        dbEntitiesSynced: 0,
        autoEvolved: 0,
        dlpRedactions: 0,
      }),
      () => ({
        vaultDir: 'localStorage',
        exportedFiles: 0,
        importedFiles: 0,
        updatedFromVault: 0,
        wikilinksSynced: 0,
        sshEntitiesSynced: 0,
        dbEntitiesSynced: 0,
        autoEvolved: 0,
        dlpRedactions: 0,
      }),
    );
  },

  async getGraph(seedId?: string): Promise<VaultGraphResponse> {
    const qs = seedId?.trim() ? `?seedId=${encodeURIComponent(seedId.trim())}` : '';
    return withSqliteFallback(
      () => runtimeMemoryFetch<VaultGraphResponse>(`/v1/memory/vault/graph${qs}`),
      async () => ({ nodes: [], edges: [], seedId: seedId || null }),
      () => {
        const list = readBrowserFallback().memories.map(fromBrowserRecord);
        return {
          nodes: list.map((m) => ({
            id: m.id,
            title: m.title,
            entityType: m.entityType || 'note',
            entityRef: m.entityRef || '',
            scope: m.scope,
            status: m.status || 'active',
            vaultPath: m.vaultPath || '',
            pinned: m.pinned,
            confidence: m.confidence ?? 0.8,
            verifiedCount: m.verifiedCount ?? 0,
            actrActivation: 0.7,
            betaUtility: 0.67,
            pprScore: seedId === m.id ? 1 : 0,
          })),
          edges: [],
          seedId: seedId || null,
        };
      },
    );
  },

  async retrieve(input: HybridRetrieveInput): Promise<HybridRetrieveResponse> {
    return withSqliteFallback(
      () =>
        runtimeMemoryFetch<HybridRetrieveResponse>('/v1/memory/retrieve', {
          method: 'POST',
          body: JSON.stringify(input),
        }),
      async () => ({
        hits: [],
        packedL1Count: 0,
        packedL0Count: 0,
        droppedCount: 0,
        usedBytes: 0,
        budgetBytes: input.budgetBytes ?? 8192,
        contextMarkdown: '',
      }),
      () => {
        const q = input.query.trim().toLowerCase();
        const budget = input.budgetBytes ?? 8192;
        const matches = readBrowserFallback()
          .memories.map(fromBrowserRecord)
          .filter((m) => !q || m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q))
          .slice(0, input.limit ?? 10);
        let used = 0;
        const hits: HybridRetrieveHit[] = matches.map((m, idx) => {
          const bytes = m.content.length + m.title.length + 32;
          const tier = idx < 2 && used + bytes <= budget ? 'L1' : 'L0';
          used += tier === 'L1' ? bytes : 120;
          return {
            entry: m,
            bm25Score: 0.7,
            semanticScore: 0.5,
            pprScore: 0,
            actrActivation: 0.7,
            betaUtility: 0.67,
            totalScore: 0.65,
            tier,
            estimatedBytes: tier === 'L1' ? bytes : 120,
            snippet: m.summary,
          };
        });
        return {
          hits,
          packedL1Count: hits.filter((h) => h.tier === 'L1').length,
          packedL0Count: hits.filter((h) => h.tier === 'L0').length,
          droppedCount: 0,
          usedBytes: used,
          budgetBytes: budget,
          contextMarkdown: hits.map((h) => `- [[${h.entry.id}]] **${h.entry.title}** — ${h.entry.summary}`).join('\n'),
        };
      },
    );
  },

  async recordFeedback(
    id: string,
    outcome: 'verified' | 'helped' | 'injected' | 'dismissed',
  ): Promise<MemoryEntry> {
    return withSqliteFallback(
      async () =>
        normalizeEntry(
          await runtimeMemoryFetch<unknown>(`/v1/memory/${encodeURIComponent(id)}/feedback`, {
            method: 'POST',
            body: JSON.stringify({ outcome }),
          }),
        ),
      async () => {
        const list = await memoryApi.list();
        const found = list.find((m) => m.id === id);
        if (!found) throw new Error('Memory entry not found');
        return found;
      },
      () => {
        const fb = readBrowserFallback();
        const found = fb.memories.find((m) => m.id === id);
        if (!found) throw new Error('Memory entry not found');
        return fromBrowserRecord(found);
      },
    );
  },

  async evolve(input: EvolveEntityInput): Promise<EvolveEntityResult> {
    return withSqliteFallback(
      async () => {
        const raw = await runtimeMemoryFetch<EvolveEntityResult>('/v1/memory/evolve', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        return { ...raw, entry: normalizeEntry(raw.entry) };
      },
      async () => {
        const created = await memoryApi.create({
          scope: input.scope || 'project',
          title: input.title,
          content: input.content,
          tags: input.tags,
          entityType: input.entityType,
          entityRef: input.entityRef,
        });
        return { action: 'created', entry: created, targetId: null, dlpRedactions: 0 };
      },
      () => {
        const now = Date.now();
        return {
          action: 'created',
          entry: normalizeEntry({
            id: `lmem_${now.toString(36)}`,
            scope: input.scope || 'project',
            title: input.title,
            content: input.content,
            entityType: input.entityType,
            entityRef: input.entityRef,
            tags: input.tags ?? [],
            createdAt: now,
            updatedAt: now,
          }),
          targetId: null,
          dlpRedactions: 0,
        };
      },
    );
  },

  async resolveEvolution(id: string, action: 'approve' | 'reject'): Promise<MemoryEntry> {
    return withSqliteFallback(
      async () =>
        normalizeEntry(
          await runtimeMemoryFetch<unknown>(
            `/v1/memory/${encodeURIComponent(id)}/resolve-evolution`,
            {
              method: 'POST',
              body: JSON.stringify({ action }),
            },
          ),
        ),
      async () => {
        const list = await memoryApi.list();
        const found = list.find((m) => m.id === id);
        if (!found) throw new Error('Evolution candidate not found');
        return found;
      },
      () => {
        const fb = readBrowserFallback();
        const found = fb.memories.find((m) => m.id === id);
        if (!found) throw new Error('Evolution candidate not found');
        return fromBrowserRecord(found);
      },
    );
  },
};

export async function handleLocalMemoryApiRequest(
  path: string,
  method: string,
  body: Record<string, unknown>,
  rawQuery = '',
): Promise<unknown> {
  const params = new URLSearchParams(rawQuery);
  const scope = params.get('scope') ?? undefined;
  const scopeId = params.get('scopeId') ?? undefined;

  if (path === '/api/v1/memory' && method === 'GET') {
    return memoryApi.list(scope, scopeId);
  }
  if (path === '/api/v1/memory' && method === 'POST') {
    return memoryApi.create({
      scope: String(body.scope || 'project'),
      scopeId: body.scopeId ? String(body.scopeId) : undefined,
      category: body.category ? String(body.category) : undefined,
      title: String(body.title || ''),
      content: String(body.content || ''),
      tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
      importance: body.importance != null ? Number(body.importance) : undefined,
      pinned: body.pinned != null ? Boolean(body.pinned) : undefined,
    });
  }
  if (path === '/api/v1/memory/search' && method === 'GET') {
    return memoryApi.search(params.get('q') ?? '', scope, Number(params.get('limit') || 20));
  }
  if (path === '/api/v1/memory/consolidate' && method === 'POST') {
    return memoryApi.consolidate(scope);
  }
  if (path === '/api/v1/memory/export' && method === 'GET') {
    return memoryApi.exportMarkdown(scope);
  }
  if (path === '/api/v1/memory/import' && method === 'POST') {
    return memoryApi.importMarkdown(String(body.scope || 'user'), String(body.markdown || ''));
  }
  if (path === '/api/v1/memory/stats' && method === 'GET') {
    return memoryApi.getStats();
  }
  if (path === '/api/v1/memory/index' && method === 'GET') {
    return memoryApi.getIndexSnapshot(scopeId);
  }
  if (path === '/api/v1/memory/scopes' && method === 'GET') {
    return memoryApi.getScopes();
  }
  if (path === '/api/v1/memory/graph' && method === 'GET') {
    const entries = await memoryApi.list(scope, scopeId);
    const nodes = entries.map((e) => ({
      id: e.id,
      title: e.title,
      scope: e.scope,
      category: e.category,
      content: e.content,
      tagsJson: e.tagsJson,
      importance: e.importance,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
    }));
    return { nodes, edges: [] };
  }
  if (path === '/api/v1/memory/edges' && method === 'POST') {
    const now = Date.now();
    return {
      id: `ledge_${now.toString(36)}`,
      sourceMemoryId: String(body.sourceMemoryId ?? body.sourceId ?? ''),
      targetMemoryId: String(body.targetMemoryId ?? body.targetId ?? ''),
      relation: String(body.relation || 'RELATES_TO'),
      weight: Number(body.weight ?? 1),
      createdAt: now,
    };
  }
  const memIdMatch = path.match(/^\/api\/v1\/memory\/([^/]+)$/);
  if (memIdMatch) {
    const mid = decodeURIComponent(memIdMatch[1]);
    if (method === 'PUT') {
      return memoryApi.update(mid, body as UpdateMemoryPayload);
    }
    if (method === 'DELETE') {
      await memoryApi.remove(mid);
      return { deleted: true };
    }
  }
  return [];
}

export interface StartupMemoryItem {
  id?: string;
  scope?: string;
  scopeId?: string | null;
  tags?: string[];
  title: string;
  summary?: string;
  content: string;
  pinned?: boolean;
  importance?: number;
  updatedAt?: number;
}

export function isSeededDemoMemory(m: {
  id?: string;
  scope?: string;
  scopeId?: string | null;
  tags?: string[];
}): boolean {
  if (m.id?.startsWith('orgmem_baseline_')) return true;
  if (
    m.scope === 'organization' &&
    m.scopeId === 'org-default' &&
    Array.isArray(m.tags) &&
    m.tags.includes('shared-org')
  ) {
    return true;
  }
  return false;
}

function normalizeScopePath(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function filterMemoriesForWorkspace<
  T extends Pick<StartupMemoryItem, 'id' | 'scope' | 'scopeId' | 'tags'>,
>(memories: readonly T[], workspaceRoot?: string | null): T[] {
  const normRoot = workspaceRoot ? normalizeScopePath(workspaceRoot) : '';
  const rootBase = normRoot ? normRoot.split('/').pop() ?? '' : '';

  return memories.filter((m) => {
    if (isSeededDemoMemory(m)) return false;
    const scope = (m.scope ?? 'project').toLowerCase();
    if (scope === 'user') return true;
    if (scope === 'project') {
      const sid = (m.scopeId ?? '').trim();
      if (!sid) return true;
      if (!normRoot || normRoot === '.') return false;
      const normSid = normalizeScopePath(sid);
      return normSid === normRoot || (rootBase.length > 0 && normSid === rootBase);
    }
    if (scope === 'organization') {
      return Boolean(m.scopeId && m.scopeId !== 'org-default');
    }
    return false;
  });
}

export function buildScopedMemoryContextBlock(
  memories: StartupMemoryItem[],
  workspaceRoot?: string | null,
): string | null {
  const filtered = filterMemoriesForWorkspace(memories, workspaceRoot);
  return buildStartupMemoryContextBlock(filtered);
}

export function buildStartupMemoryContextBlock(memories: StartupMemoryItem[]): string | null {
  if (!memories || memories.length === 0) return null;
  const scoped = memories
    .filter((m) => {
      const s = m.scope ?? 'project';
      return s === 'organization' || s === 'user' || s === 'project';
    })
    .sort(
      (a, b) =>
        Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
        (b.importance ?? 6) - (a.importance ?? 6) ||
        (b.updatedAt ?? 0) - (a.updatedAt ?? 0),
    )
    .slice(0, 16);
  if (scoped.length === 0) return null;

  const lines: string[] = [];
  let bytes = 0;
  for (const m of scoped) {
    const excerpt = (m.summary?.trim() || m.content.replace(/\s+/g, ' ').trim()).slice(0, 140);
    const day = m.updatedAt ? new Date(m.updatedAt).toISOString().slice(0, 10) : '';
    const line = `- [${m.scope ?? 'project'}] **${m.title}**: ${excerpt}${day ? ` (${day})` : ''}`;
    if (bytes + line.length > 3600) break;
    lines.push(line);
    bytes += line.length + 1;
  }
  if (lines.length === 0) return null;
  return `<mateone_memory_index>\n${lines.join('\n')}\n</mateone_memory_index>`;
}

export function prependStartupMemoryContext(
  prompt: string,
  priorMessagesCount: number,
  memories: StartupMemoryItem[],
): string {
  if (priorMessagesCount > 0 || !memories.length || prompt.includes('<mateone_memory_index>')) {
    return prompt;
  }
  const block = buildStartupMemoryContextBlock(memories);
  return block ? `${block}\n\n${prompt}` : prompt;
}
