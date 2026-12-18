import { getConnectionConfig } from './connection';

export interface PermissionOptionItem {
  optionId: string;
  label: string;
  kind: string;
}

export interface PendingPermissionItem {
  requestId: string;
  turnId: string;
  sessionId?: string | null;
  harness: string;
  kind: string;
  title: string;
  detail: string;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  riskReasons: string[];
  options: PermissionOptionItem[];
  createdAtMs?: number;
}

export interface DiffLineItem {
  kind: 'context' | 'added' | 'removed';
  oldLine?: number | null;
  newLine?: number | null;
  content: string;
}

export interface DiffHunkItem {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLineItem[];
}

export interface FileChangeEntryItem {
  path: string;
  kind: 'created' | 'modified' | 'deleted';
  beforeHash?: string | null;
  afterHash?: string | null;
  hunks: DiffHunkItem[];
  addedLines: number;
  removedLines: number;
}

export interface TurnChangeSetItem {
  turnId: string;
  sessionId: string;
  recordedAtMs: number;
  files: FileChangeEntryItem[];
  totalAdded: number;
  totalRemoved: number;
  revertedPaths: string[];
  worktreeBranch?: string | null;
}

export interface SessionDiffAggregateItem {
  sessionId: string;
  turnCount: number;
  touchedPaths: string[];
  totalAdded: number;
  totalRemoved: number;
}

export interface SessionChangeSetsSummary {
  sessionId: string;
  aggregate: SessionDiffAggregateItem;
  changeSets: TurnChangeSetItem[];
}

export interface RevertChangeSetResponse {
  turnId: string;
  revertedPaths: string[];
  skippedPaths: string[];
}

export interface ReapplyChangeSetResponse {
  turnId: string;
  reappliedPaths: string[];
  skippedPaths: string[];
}

export interface GitWorktreeItem {
  path: string;
  head: string;
  branch?: string | null;
  bare: boolean;
}

export interface RuntimeProcessSample {
  pid: number;
  role: string;
  harness: string;
  status: string;
  cpuPct: number;
  memoryMb: number;
  uptimeSecs: number;
  cwd?: string | null;
  cancellableTurnId?: string | null;
}

export interface RuntimePoolStats {
  idleProcesses: number;
  activeKeys: number;
  evictedTotal: number;
}

export interface RuntimeResourceSnapshot {
  daemonPid: number;
  daemonCpuPct: number;
  daemonMemoryMb: number;
  totalChildMemoryMb: number;
  totalChildCpuPct: number;
  inFlightTurns: number;
  acpPool: RuntimePoolStats;
  codexPool: RuntimePoolStats;
  pendingPermissions: number;
  processes: RuntimeProcessSample[];
  sampledAtMs: number;
}

async function runtimeFetchJson<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 5000,
): Promise<T> {
  const cfg = getConnectionConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.localRuntimeUrl}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const errBody = (await res.json()) as { error?: string; message?: string };
        msg = errBody.error || errBody.message || msg;
      } catch {
        // ignore non-json body
      }
      throw new Error(msg);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export function normalizePermissionItem(raw: Record<string, unknown>): PendingPermissionItem {
  const rawOptions = Array.isArray(raw.options) ? raw.options : [];
  const riskRaw = String(raw.risk_level ?? raw.riskLevel ?? 'medium').toLowerCase();
  const riskLevel =
    riskRaw === 'low' || riskRaw === 'high' || riskRaw === 'critical' ? riskRaw : 'medium';
  return {
    requestId: String(raw.request_id ?? raw.requestId ?? ''),
    turnId: String(raw.turn_id ?? raw.turnId ?? ''),
    sessionId:
      typeof raw.session_id === 'string'
        ? raw.session_id
        : typeof raw.sessionId === 'string'
          ? raw.sessionId
          : null,
    harness: String(raw.harness ?? 'cli'),
    kind: String(raw.kind ?? 'tool'),
    title: String(raw.title ?? 'Permission request'),
    detail: String(raw.detail ?? ''),
    riskLevel,
    riskReasons: Array.isArray(raw.risk_reasons ?? raw.riskReasons)
      ? ((raw.risk_reasons ?? raw.riskReasons) as unknown[]).map((x) => String(x))
      : [],
    options: rawOptions.map((o) => {
      const obj = o as Record<string, unknown>;
      return {
        optionId: String(obj.option_id ?? obj.optionId ?? ''),
        label: String(obj.label ?? obj.option_id ?? 'Allow'),
        kind: String(obj.kind ?? 'allow_once'),
      };
    }),
    createdAtMs: Number(raw.created_at_ms ?? raw.createdAtMs ?? Date.now()),
  };
}

export function normalizeTurnChangeSet(raw: Record<string, unknown>): TurnChangeSetItem {
  const rawFiles = Array.isArray(raw.files) ? raw.files : [];
  return {
    turnId: String(raw.turn_id ?? raw.turnId ?? ''),
    sessionId: String(raw.session_id ?? raw.sessionId ?? ''),
    recordedAtMs: Number(raw.recorded_at_ms ?? raw.recordedAtMs ?? Date.now()),
    totalAdded: Number(raw.total_added ?? raw.totalAdded ?? 0),
    totalRemoved: Number(raw.total_removed ?? raw.totalRemoved ?? 0),
    revertedPaths: Array.isArray(raw.reverted_paths ?? raw.revertedPaths)
      ? ((raw.reverted_paths ?? raw.revertedPaths) as unknown[]).map((p) => String(p))
      : [],
    worktreeBranch:
      typeof raw.worktree_branch === 'string'
        ? raw.worktree_branch
        : typeof raw.worktreeBranch === 'string'
          ? raw.worktreeBranch
          : null,
    files: rawFiles.map((f) => {
      const fileObj = f as Record<string, unknown>;
      const rawHunks = Array.isArray(fileObj.hunks) ? fileObj.hunks : [];
      const kindStr = String(fileObj.kind ?? 'modified').toLowerCase();
      const kind =
        kindStr === 'created' || kindStr === 'deleted' ? kindStr : 'modified';
      return {
        path: String(fileObj.path ?? ''),
        kind,
        beforeHash:
          typeof fileObj.before_hash === 'string'
            ? fileObj.before_hash
            : typeof fileObj.beforeHash === 'string'
              ? fileObj.beforeHash
              : null,
        afterHash:
          typeof fileObj.after_hash === 'string'
            ? fileObj.after_hash
            : typeof fileObj.afterHash === 'string'
              ? fileObj.afterHash
              : null,
        addedLines: Number(fileObj.added_lines ?? fileObj.addedLines ?? 0),
        removedLines: Number(fileObj.removed_lines ?? fileObj.removedLines ?? 0),
        hunks: rawHunks.map((h) => {
          const hk = h as Record<string, unknown>;
          const linesRaw = Array.isArray(hk.lines) ? hk.lines : [];
          return {
            oldStart: Number(hk.old_start ?? hk.oldStart ?? 1),
            oldCount: Number(hk.old_count ?? hk.oldCount ?? 0),
            newStart: Number(hk.new_start ?? hk.newStart ?? 1),
            newCount: Number(hk.new_count ?? hk.newCount ?? 0),
            lines: linesRaw.map((ln) => {
              const l = ln as Record<string, unknown>;
              const lk = String(l.kind ?? 'context').toLowerCase();
              return {
                kind: lk === 'added' || lk === 'removed' ? lk : 'context',
                oldLine:
                  typeof l.old_line === 'number'
                    ? l.old_line
                    : typeof l.oldLine === 'number'
                      ? l.oldLine
                      : null,
                newLine:
                  typeof l.new_line === 'number'
                    ? l.new_line
                    : typeof l.newLine === 'number'
                      ? l.newLine
                      : null,
                content: String(l.content ?? ''),
              };
            }),
          };
        }),
      };
    }),
  };
}

export async function fetchPendingCliPermissions(
  turnId?: string,
): Promise<PendingPermissionItem[]> {
  const qs = turnId ? `?turn_id=${encodeURIComponent(turnId)}` : '';
  const list = await runtimeFetchJson<Array<Record<string, unknown>>>(
    `/v1/cli/permissions/pending${qs}`,
  );
  return list.map(normalizePermissionItem);
}

export async function resolveCliPermission(
  requestId: string,
  decision: 'allow_once' | 'allow_session' | 'reject',
  optionId?: string,
  scope?: string,
): Promise<{ ok: boolean; requestId: string; decision: string }> {
  const raw = await runtimeFetchJson<{
    ok: boolean;
    request_id?: string;
    requestId?: string;
    decision: string;
  }>(`/v1/cli/permissions/${encodeURIComponent(requestId)}/resolve`, {
    method: 'POST',
    body: JSON.stringify({
      decision,
      option_id: optionId || undefined,
      scope: scope || undefined,
    }),
  });
  return {
    ok: Boolean(raw.ok),
    requestId: raw.request_id ?? raw.requestId ?? requestId,
    decision: raw.decision ?? decision,
  };
}

export async function fetchSessionChangeSetsSummary(
  sessionId: string,
): Promise<SessionChangeSetsSummary> {
  const raw = await runtimeFetchJson<{
    session_id?: string;
    aggregate?: Record<string, unknown>;
    change_sets?: Array<Record<string, unknown>>;
  }>(`/v1/sessions/${encodeURIComponent(sessionId)}/change-sets/summary`);
  const agg = raw.aggregate ?? {};
  return {
    sessionId: raw.session_id ?? sessionId,
    aggregate: {
      sessionId: String(agg.session_id ?? sessionId),
      turnCount: Number(agg.turn_count ?? 0),
      touchedPaths: Array.isArray(agg.touched_paths)
        ? agg.touched_paths.map((p) => String(p))
        : [],
      totalAdded: Number(agg.total_added ?? 0),
      totalRemoved: Number(agg.total_removed ?? 0),
    },
    changeSets: Array.isArray(raw.change_sets)
      ? raw.change_sets.map(normalizeTurnChangeSet)
      : [],
  };
}

async function postTurnChangeSetOp(
  sessionId: string,
  turnId: string,
  op: 'revert' | 'reapply',
  repoDir: string,
  path?: string,
): Promise<{ turn_id?: string; reverted_paths?: string[]; reapplied_paths?: string[]; skipped_paths?: string[] }> {
  return runtimeFetchJson(
    `/v1/sessions/${encodeURIComponent(sessionId)}/change-sets/${encodeURIComponent(turnId)}/${op}`,
    {
      method: 'POST',
      body: JSON.stringify({
        repo_dir: repoDir,
        path: path || undefined,
      }),
    },
  );
}

export async function revertTurnChangeSet(
  sessionId: string,
  turnId: string,
  repoDir: string,
  path?: string,
): Promise<RevertChangeSetResponse> {
  const raw = await postTurnChangeSetOp(sessionId, turnId, 'revert', repoDir, path);
  return {
    turnId: raw.turn_id ?? turnId,
    revertedPaths: raw.reverted_paths ?? [],
    skippedPaths: raw.skipped_paths ?? [],
  };
}

export async function reapplyTurnChangeSet(
  sessionId: string,
  turnId: string,
  repoDir: string,
  path?: string,
): Promise<ReapplyChangeSetResponse> {
  const raw = await postTurnChangeSetOp(sessionId, turnId, 'reapply', repoDir, path);
  return {
    turnId: raw.turn_id ?? turnId,
    reappliedPaths: raw.reapplied_paths ?? [],
    skippedPaths: raw.skipped_paths ?? [],
  };
}

export async function listGitWorktrees(repoDir: string): Promise<GitWorktreeItem[]> {
  return runtimeFetchJson<GitWorktreeItem[]>('/v1/git/worktrees', {
    method: 'POST',
    body: JSON.stringify({ repo_dir: repoDir }),
  });
}

export async function isolateSessionWorktree(
  repoDir: string,
  slug: string,
): Promise<GitWorktreeItem> {
  return runtimeFetchJson<GitWorktreeItem>('/v1/git/worktrees/isolate', {
    method: 'POST',
    body: JSON.stringify({ repo_dir: repoDir, slug }),
  });
}

export async function removeGitWorktree(
  repoDir: string,
  worktreePath: string,
  force = false,
): Promise<void> {
  await runtimeFetchJson('/v1/git/worktrees/remove', {
    method: 'POST',
    body: JSON.stringify({
      repo_dir: repoDir,
      worktree_path: worktreePath,
      force,
    }),
  });
}

export interface WorktreeCleanupResult {
  cleaned: boolean;
  reason: string;
  branchDeleted: boolean;
}

export async function cleanupWorktreeSafe(
  repoDir: string,
  worktreePath: string,
  force = false,
): Promise<WorktreeCleanupResult> {
  return runtimeFetchJson<WorktreeCleanupResult>('/v1/git/worktrees/cleanup', {
    method: 'POST',
    body: JSON.stringify({
      repoDir,
      worktreePath,
      force,
    }),
  });
}

export async function fetchRuntimeResources(): Promise<RuntimeResourceSnapshot> {
  return runtimeFetchJson<RuntimeResourceSnapshot>('/v1/runtime/resources');
}

export async function evictRuntimePools(): Promise<{ evicted: number }> {
  return runtimeFetchJson<{ evicted: number }>('/v1/runtime/pools/evict', {
    method: 'POST',
  });
}

export interface WorkspacePortEntry {
  port: number;
  pid: number;
  processName: string;
  command: string;
  bindHost: string;
  connectHost: string;
  url: string;
  inWorkspace: boolean;
  attribution: 'cwd' | 'command' | 'none' | string;
  isMateone: boolean;
}

export interface WorkspacePortScanResponse {
  platform: string;
  ports: WorkspacePortEntry[];
  scannedAtMs: number;
}

export async function fetchWorkspacePorts(workspaceRoot?: string): Promise<WorkspacePortScanResponse> {
  const clean = workspaceRoot?.trim() ?? '';
  const qs = clean ? `?root=${encodeURIComponent(clean)}` : '';
  return runtimeFetchJson<WorkspacePortScanResponse>(`/v1/workspace/ports${qs}`);
}

export async function killWorkspacePort(
  pid: number,
  port: number,
): Promise<{ ok: boolean; pid: number; port: number; message: string }> {
  return runtimeFetchJson<{ ok: boolean; pid: number; port: number; message: string }>(
    '/v1/workspace/ports/kill',
    {
      method: 'POST',
      body: JSON.stringify({ pid, port }),
    },
  );
}

export interface QuickCommandItem {
  id: string;
  label: string;
  command: string;
  source: string;
  category: 'dev' | 'test' | 'build' | 'lint' | 'other' | string;
}

export interface QuickCommandsDiscoveryResponse {
  root: string;
  commands: QuickCommandItem[];
}

export async function fetchWorkspaceQuickCommands(
  workspaceRoot?: string,
): Promise<QuickCommandsDiscoveryResponse> {
  const clean = workspaceRoot?.trim() ?? '';
  const qs = clean ? `?root=${encodeURIComponent(clean)}` : '';
  return runtimeFetchJson<QuickCommandsDiscoveryResponse>(`/v1/workspace/quick-commands${qs}`);
}

export interface CleanupCandidateItem {
  id: string;
  path: string;
  relativePath: string;
  category: 'worktree' | 'cache' | 'build' | string;
  sizeBytes: number;
  fileCount: number;
  safeDefault: boolean;
  warning?: string | null;
}

export interface WorkspaceCleanupScanResponse {
  root: string;
  candidates: CleanupCandidateItem[];
  totalReclaimableBytes: number;
  safeReclaimableBytes: number;
  scannedAtMs: number;
}

export interface WorkspaceCleanupExecuteResponse {
  removedIds: string[];
  skipped: Array<{ id: string; reason: string }>;
  freedBytes: number;
}

export async function scanWorkspaceCleanup(
  workspaceRoot?: string,
): Promise<WorkspaceCleanupScanResponse> {
  const clean = workspaceRoot?.trim() ?? '';
  const qs = clean ? `?root=${encodeURIComponent(clean)}` : '';
  return runtimeFetchJson<WorkspaceCleanupScanResponse>(`/v1/workspace/cleanup/scan${qs}`);
}

export async function executeWorkspaceCleanup(
  root: string,
  ids: string[],
  allowDirty = false,
): Promise<WorkspaceCleanupExecuteResponse> {
  return runtimeFetchJson<WorkspaceCleanupExecuteResponse>('/v1/workspace/cleanup/execute', {
    method: 'POST',
    body: JSON.stringify({ root, ids, allowDirty }),
  });
}

export interface DiagnosticCliSummary {
  kind: string;
  displayName: string;
  installed: boolean;
  version?: string | null;
  loggedIn: boolean;
}

export interface DiagnosticBundleResponse {
  generatedAtMs: number;
  appVersion: string;
  os: string;
  arch: string;
  daemonPid: number;
  daemonMemoryMb: number;
  inFlightTurns: number;
  idleAcpProcesses: number;
  idleCodexProcesses: number;
  localSessionsCount: number;
  localCliSummary: DiagnosticCliSummary[];
  recentDaemonLogLines: string[];
}

export async function fetchDiagnosticBundle(): Promise<DiagnosticBundleResponse> {
  return runtimeFetchJson<DiagnosticBundleResponse>('/v1/runtime/diagnostics/bundle', {}, 8000);
}
