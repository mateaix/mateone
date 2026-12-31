import { getConnectionConfig } from '../../lib/connection';
import type { DbEngineId } from './icons/dbIcons';

export type DbEnvironment = 'dev' | 'staging' | 'prod';
export type DbSslMode = 'disable' | 'prefer' | 'require' | 'verify_full';
export type SqlRiskClass = 'safe_read' | 'guarded_write' | 'high_risk';

export const OPEN_DB_DRAWER_EVENT = 'mateone:open-db-drawer';

export interface DbFingerprint {
  serverVersion: string;
  variant: string;
  charset?: string;
  timezone?: string;
  isReadOnlyReplica: boolean;
  capabilities: {
    hasPgStatStatements: boolean;
    hasPerformanceSchema: boolean;
    hasSysSchema: boolean;
    canExplain: boolean;
    isSuperuserOrAdmin: boolean;
  };
}

export interface DbConnectionAsset {
  id: string;
  name: string;
  engine: DbEngineId;
  detectedVariant?: string;
  detectedVersion?: string;
  environment: DbEnvironment;
  readOnlyLock: boolean;
  host: string;
  port: number;
  database: string;
  username: string;
  filePath?: string;
  sslMode: DbSslMode;
  sshHostId?: string;
  tags: string[];
  maskSensitiveColumns: boolean;
  maxRows: number;
  timeoutSecs: number;
  hasPasswordSecret: boolean;
  status: 'unknown' | 'connected' | 'error';
  lastError?: string;
  lastLatencyMs?: number;
  fingerprint?: DbFingerprint;
  source: string;
  notes: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DbConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  detectedVariant?: string;
  detectedVersion?: string;
  fingerprint?: DbFingerprint;
}

export interface UpsertDbConnectionPayload {
  id?: string;
  name: string;
  engine: DbEngineId;
  environment?: DbEnvironment;
  readOnlyLock?: boolean;
  host?: string;
  port?: number;
  database?: string;
  username?: string;
  password?: string;
  clearPassword?: boolean;
  filePath?: string;
  sslMode?: DbSslMode;
  sshHostId?: string;
  tags?: string[];
  maskSensitiveColumns?: boolean;
  maxRows?: number;
  timeoutSecs?: number;
  source?: string;
  notes?: string;
}

export interface ParsedDsn {
  engine: DbEngineId;
  host: string;
  port: number;
  database: string;
  username: string;
  hasPassword: boolean;
  password?: string;
  filePath?: string;
  sslMode: DbSslMode;
  detectedBy: string;
}

export interface DiscoveredDataSource {
  id: string;
  engine: DbEngineId;
  name: string;
  source: string;
  sourceDetail: string;
  host: string;
  port: number;
  database: string;
  username: string;
  filePath?: string;
  sslMode: DbSslMode;
  hasSecret: boolean;
  secretPreview?: string;
  detectedVersion?: string;
  detectedVariant?: string;
  confidence: number;
}

export interface QueryResult {
  columns: string[];
  columnTypes: string[];
  rows: unknown[][];
  rowCount: number;
  affectedRows?: number;
  elapsedMs: number;
  truncated: boolean;
  limitInjected: boolean;
  maskedColumns: string[];
  executedSql: string;
}

export interface SqlAnalysis {
  originalSql: string;
  rewrittenSql: string;
  classification: SqlRiskClass;
  statementKind: string;
  allowedDirectRead: boolean;
  requiresApproval: boolean;
  limitInjected: boolean;
  warnings: string[];
  blockReason?: string;
}

export interface SqlFormatResult {
  formattedSql: string;
  elapsedMs: number;
}

export interface SqlLintResult {
  valid: boolean;
  errorMessage?: string;
  errorLine?: number;
  errorColumn?: number;
  statementCount: number;
  analysis: SqlAnalysis;
  elapsedMs: number;
}

export interface DbSqlProposal {
  id: string;
  connectionId: string;
  sql: string;
  sqlSha256: string;
  analysis: SqlAnalysis;
  rationale: string;
  explainPreview?: string;
  status: 'pending' | 'approved' | 'rejected' | 'executed' | 'expired';
  approvalToken?: string;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface TableSummary {
  schema: string;
  name: string;
  tableType: string;
  estimatedRows?: number;
  sizeBytes?: number;
  comment?: string;
}

export interface TableDetail {
  schema: string;
  name: string;
  columns: Array<{
    name: string;
    dataType: string;
    nullable: boolean;
    defaultValue?: string;
    isPrimaryKey: boolean;
    comment?: string;
  }>;
  primaryKey: string[];
  indexes: Array<{
    name: string;
    columns: string[];
    unique: boolean;
    primary: boolean;
    indexType?: string;
  }>;
  foreignKeys: Array<{
    name: string;
    column: string;
    refTable: string;
    refColumn: string;
  }>;
  ddl?: string;
  estimatedRows?: number;
  sizeBytes?: number;
}

export interface DbAuditEntry {
  id: number;
  tsMs: number;
  actor: string;
  connectionId: string;
  connectionName: string;
  engine: string;
  environment: string;
  action: string;
  sqlHash: string;
  sqlPreview: string;
  classification: SqlRiskClass;
  decision: string;
  rowCount?: number;
  maskedCount: number;
  elapsedMs: number;
  error?: string;
  prevHash: string;
  entryHash: string;
}

export interface AuditChainVerification {
  valid: boolean;
  totalEntries: number;
  legacyEntries: number;
  verifiedEntries: number;
  firstBrokenId?: number;
  reason?: string;
  tipHash?: string;
}

export interface DbInspectionReport {
  connectionId: string;
  name?: string;
  engine: DbEngineId;
  variant: string;
  version: string;
  inspectedAtMs?: number;
  elapsedMs?: number;
  healthScore: number;
  grade: string;
  summary: string;
  metrics: Record<string, unknown>;
  checks?: Array<{ name: string; status: string; detail: string }>;
  findings: Array<{
    severity: 'P0' | 'P1' | 'P2' | 'Info';
    category: string;
    title: string;
    detail: string;
    evidence?: string;
    suggestedSql?: string;
  }>;
  skippedChecks: Array<{ check: string; reason: string }>;
  markdown?: string;
}

const DEFAULT_DB_TIMEOUT_MS = 30_000;

async function dbFetch<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<T> {
  const base = getConnectionConfig().localRuntimeUrl.replace(/\/+$/, '');
  const timeoutMs = init?.timeoutMs ?? DEFAULT_DB_TIMEOUT_MS;
  const controller = new AbortController();
  const externalSignal = init?.signal;

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = globalThis.setTimeout(
    () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
    timeoutMs,
  );

  try {
    const resp = await fetch(`${base}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-mateone-actor': 'human_ui',
        ...(init?.headers ?? {}),
      },
    });
    const text = await resp.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    if (!resp.ok) {
      const errMsg =
        json && typeof json === 'object' && 'error' in json
          ? String((json as { error: unknown }).error)
          : `HTTP ${resp.status}`;
      throw new Error(errMsg);
    }
    return json as T;
  } finally {
    globalThis.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export const listDbConnections = (signal?: AbortSignal) =>
  dbFetch<DbConnectionAsset[]>('/v1/db/connections', { signal });

export const saveDbConnection = (payload: UpsertDbConnectionPayload) =>
  dbFetch<DbConnectionAsset>(
    payload.id ? `/v1/db/connections/${encodeURIComponent(payload.id)}` : '/v1/db/connections',
    {
      method: payload.id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    },
  );

export const deleteDbConnection = (id: string) =>
  dbFetch<{ deleted: boolean }>(`/v1/db/connections/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const testDbConnection = (id: string, signal?: AbortSignal) =>
  dbFetch<DbConnectionAsset>(`/v1/db/connections/${encodeURIComponent(id)}/test`, {
    method: 'POST',
    body: '{}',
    signal,
    timeoutMs: 15_000,
  });

export const testDbDraftConnection = (
  payload: UpsertDbConnectionPayload,
  signal?: AbortSignal,
) =>
  dbFetch<DbConnectionTestResult>('/v1/db/connections/test-draft', {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
    timeoutMs: 15_000,
  });

export const parseDbDsn = (dsn: string) =>
  dbFetch<ParsedDsn>('/v1/db/parse-dsn', {
    method: 'POST',
    body: JSON.stringify({ dsn }),
  });

export const discoverDatabases = (
  workspaceRoot?: string,
  probeLocal = true,
  signal?: AbortSignal,
) =>
  dbFetch<{ discovered: DiscoveredDataSource[]; count: number }>('/v1/db/discover', {
    method: 'POST',
    body: JSON.stringify({ workspaceRoot, probeLocal }),
    signal,
    timeoutMs: 12_000,
  });

export const listDbSchemas = (id: string, signal?: AbortSignal) =>
  dbFetch<{ schemas: string[]; defaultSchema?: string }>(
    `/v1/db/connections/${encodeURIComponent(id)}/schemas`,
    { signal },
  );

export const listDbTables = (
  id: string,
  schema?: string,
  search?: string,
  signal?: AbortSignal,
) => {
  const qs = new URLSearchParams();
  if (schema) qs.set('schema', schema);
  if (search) qs.set('search', search);
  const s = qs.toString();
  return dbFetch<TableSummary[]>(
    `/v1/db/connections/${encodeURIComponent(id)}/tables${s ? `?${s}` : ''}`,
    { signal },
  );
};

export const describeDbTable = (
  id: string,
  table: string,
  schema?: string,
  signal?: AbortSignal,
) => {
  const s = schema ? `?schema=${encodeURIComponent(schema)}` : '';
  return dbFetch<TableDetail>(
    `/v1/db/connections/${encodeURIComponent(id)}/tables/${encodeURIComponent(table)}${s}`,
    { signal },
  );
};

export const runDbReadonlyQuery = (
  id: string,
  sql: string,
  maxRows?: number,
  signal?: AbortSignal,
) =>
  dbFetch<QueryResult>(`/v1/db/connections/${encodeURIComponent(id)}/query`, {
    method: 'POST',
    body: JSON.stringify({ sql, maxRows }),
    signal,
    timeoutMs: 45_000,
  });

export const explainDbSql = (id: string, sql: string, signal?: AbortSignal) =>
  dbFetch<{ sql: string; planText: string; elapsedMs: number }>(
    `/v1/db/connections/${encodeURIComponent(id)}/explain`,
    {
      method: 'POST',
      body: JSON.stringify({ sql }),
      signal,
    },
  );

export const formatDbSql = (sql: string, engine?: DbEngineId, compact = false) =>
  dbFetch<SqlFormatResult>('/v1/db/sql/format', {
    method: 'POST',
    body: JSON.stringify({ sql, engine, compact }),
    timeoutMs: 8_000,
  });

export const lintDbSql = (
  sql: string,
  opts?: { engine?: DbEngineId; connectionId?: string },
  signal?: AbortSignal,
) =>
  dbFetch<SqlLintResult>('/v1/db/sql/lint', {
    method: 'POST',
    body: JSON.stringify({ sql, engine: opts?.engine, connectionId: opts?.connectionId }),
    signal,
    timeoutMs: 8_000,
  });

export const approveDbProposal = (connectionId: string, proposalId: string, approved: boolean) =>
  dbFetch<DbSqlProposal>(
    `/v1/db/connections/${encodeURIComponent(connectionId)}/execute/approve`,
    {
      method: 'POST',
      body: JSON.stringify({ proposalId, approved }),
    },
  );

export const executeGuardedDbSql = (connectionId: string, sql: string, approvalToken?: string) =>
  dbFetch<QueryResult>(`/v1/db/connections/${encodeURIComponent(connectionId)}/execute`, {
    method: 'POST',
    body: JSON.stringify({ sql, approvalToken }),
  });

export const inspectDatabase = (id: string, signal?: AbortSignal) =>
  dbFetch<DbInspectionReport>(`/v1/db/connections/${encodeURIComponent(id)}/inspect`, {
    method: 'POST',
    body: '{}',
    signal,
    timeoutMs: 45_000,
  });

export const listDbProposals = () => dbFetch<DbSqlProposal[]>('/v1/db/proposals');

export const listDbAudit = (
  connectionId?: string,
  limit = 100,
  filters?: { actor?: string; decision?: string; classification?: string },
) => {
  const qs = new URLSearchParams();
  if (connectionId) qs.set('connectionId', connectionId);
  if (filters?.actor && filters.actor !== 'all') qs.set('actor', filters.actor);
  if (filters?.decision && filters.decision !== 'all') qs.set('decision', filters.decision);
  if (filters?.classification && filters.classification !== 'all') {
    qs.set('classification', filters.classification);
  }
  qs.set('limit', String(limit));
  return dbFetch<DbAuditEntry[]>(`/v1/db/audit?${qs.toString()}`);
};

export const verifyDbAuditChain = () =>
  dbFetch<AuditChainVerification>('/v1/db/audit/verify');

export async function exportDbAudit(
  format: 'csv' | 'ndjson',
  connectionId?: string,
  limit = 500,
): Promise<string> {
  const base = getConnectionConfig().localRuntimeUrl.replace(/\/+$/, '');
  const qs = new URLSearchParams();
  qs.set('format', format);
  if (connectionId) qs.set('connectionId', connectionId);
  qs.set('limit', String(limit));
  const resp = await fetch(`${base}/v1/db/audit/export?${qs.toString()}`, {
    headers: { 'x-mateone-actor': 'human_ui' },
  });
  if (!resp.ok) {
    throw new Error(`Export failed: HTTP ${resp.status}`);
  }
  return resp.text();
}

export function parseDbSlashCommand(
  input: string,
): { action: 'open' | 'discover' | 'inspect' | 'query'; target?: string; prompt?: string } | null {
  const trimmed = input.trim();
  if (trimmed === '/db') return { action: 'open' };
  if (!trimmed.startsWith('/db ')) return null;
  const rest = trimmed.slice(4).trim();
  if (rest === 'discover' || rest === 'scan') return { action: 'discover' };
  if (rest.startsWith('inspect ')) {
    return { action: 'inspect', target: rest.slice(8).trim() };
  }
  const spaceIdx = rest.indexOf(' ');
  if (spaceIdx === -1) return { action: 'open', target: rest };
  return {
    action: 'query',
    target: rest.slice(0, spaceIdx).trim(),
    prompt: rest.slice(spaceIdx + 1).trim(),
  };
}

export function extractInlineDbMentions(text: string): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  const re = /(?:^|[\s(（])@db:(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9._\-\u4e00-\u9fa5]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const token = m[1] || m[2] || m[3];
    if (token) add(token);
  }
  const slash = parseDbSlashCommand(text);
  if (slash?.action === 'query' && slash.target) {
    add(slash.target);
  }
  return out;
}

export function openDbDrawer(detail?: {
  tab?: 'connections' | 'console' | 'inspect' | 'audit';
  connectionId?: string;
  initialSql?: string;
}) {
  window.dispatchEvent(new CustomEvent(OPEN_DB_DRAWER_EVENT, { detail }));
}
