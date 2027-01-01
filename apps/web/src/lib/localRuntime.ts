import { apiRequest } from './api';
import {
  getConnectionConfig,
  getDefaultConnectionConfig,
  isLoopbackUrl,
  isTauriDesktop,
  type ConnectionConfig,
} from './connection';
import {
  normalizePermissionItem,
  normalizeTurnChangeSet,
  type PendingPermissionItem,
  type TurnChangeSetItem,
} from './engineeringApi';
import { shouldUseLocalWorkspaceStore } from './localWorkspaceStore';
import type { LocalDiscoveryReport, ProbeProviderResult } from '../features/models/types';

export type ExecutionPlane = 'local' | 'backend';

export interface LocalServiceHealth {
  id: 'bridge' | 'runtime' | 'relay' | 'mcp';
  label: string;
  url: string;
  ok: boolean;
  latencyMs: number;
  version?: string;
  details?: string;
  error?: string;
}

export interface LocalCliCapabilities {
  streaming: boolean;
  tools: boolean;
  resume: boolean;
  worktrees: boolean;
  planMode: boolean;
  effort: boolean;
  customBaseUrl: boolean;
  cancel: boolean;
  permissionModes: string[];
}

export interface LocalCliHarnessInfo {
  kind: string;
  binary: string;
  displayName?: string;
  region?: 'domestic' | 'global' | string;
  vendor?: string;
  brandKey?: string;
  available: boolean;
  version?: string | null;
  resolvedPath?: string | null;
  loggedIn?: boolean;
  authSummary?: string | null;
  loginCommand?: string | null;
  protocol?: string;
  installHint?: string | null;
  installSource?: string | null;
  writable?: boolean | null;
  defaultModels?: string[];
  detectedModel?: string | null;
  capabilities?: LocalCliCapabilities;
}

export interface CliUpdateCheckItem {
  kind: string;
  displayName: string;
  currentVersion: string | null;
  latestVersion: string | null;
  updateAvailable: boolean;
  installSource: string | null;
  writable: boolean;
  canAutoUpdate: boolean;
  updateCommand: string | null;
  readOnlyReason: string | null;
  checkError: string | null;
}

export interface CliUpdateRunResult {
  kind: string;
  ok: boolean;
  command: string;
  previousVersion: string | null;
  newVersion: string | null;
  output: string;
  error: string | null;
}

export interface DesktopRuntimeInfo {
  isDesktop: boolean;
  platform: string;
  appVersion?: string;
  daemonManaged: boolean;
  daemonPid?: number | null;
  bridgePort: number;
  runtimePort: number;
  relayPort: number;
  mcpPort: number;
}

export interface DesktopAppUpdateInfo {
  currentVersion: string;
  updateAvailable: boolean;
  latestVersion?: string | null;
  releaseDate?: string | null;
  releaseNotes?: string | null;
  checkedAtMs: number;
}

export interface DesktopAppUpdateInstallResult {
  installed: boolean;
  version?: string | null;
  message: string;
}

export interface LocalEngineProbeReport {
  services: LocalServiceHealth[];
  harnesses: LocalCliHarnessInfo[];
  desktop: DesktopRuntimeInfo | null;
}

export interface WorkspaceFileEntry {
  relativePath: string;
  name: string;
  isDir: boolean;
  sizeBytes: number;
}

export interface WorkspaceFileReadResult {
  relativePath: string;
  content: string;
  sizeBytes: number;
  truncated: boolean;
  mediaKind?: 'image' | 'model3d' | 'binary';
  revision?: number;
}

export interface WorkspaceGitContextInfo {
  repoRoot: string;
  branch: string;
  headCommit: string;
  dirty: boolean;
  changedFiles: string[];
}

export interface WorkspaceGitDiffResult {
  repoRoot: string;
  staged: boolean;
  diffText: string;
}

export interface WorkspaceShellExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  blocked: boolean;
  blockedReason: string | null;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  options: RequestInit = {},
  timeoutMs = 3000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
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
        const body = (await res.json()) as { error?: string; message?: string };
        msg = body.error || body.message || msg;
      } catch {
        // ignore non-json error body
      }
      throw new Error(msg);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function getDesktopRuntimeInfo(): Promise<DesktopRuntimeInfo | null> {
  if (!isTauriDesktop()) return null;
  try {
    const w = window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    };
    if (w.__TAURI_INTERNALS__?.invoke) {
      return await w.__TAURI_INTERNALS__.invoke<DesktopRuntimeInfo>('get_desktop_runtime_info');
    }
  } catch {
    // ignore outside Tauri runtime
  }
  return null;
}

export async function restartDesktopLocalDaemon(): Promise<DesktopRuntimeInfo | null> {
  if (!isTauriDesktop()) return null;
  try {
    const w = window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    };
    if (w.__TAURI_INTERNALS__?.invoke) {
      return await w.__TAURI_INTERNALS__.invoke<DesktopRuntimeInfo>('restart_local_daemon');
    }
  } catch {
    // ignore
  }
  return null;
}

export async function pickDesktopWorkspaceDirectory(
  initialDir?: string,
): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  try {
    const w = window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    };
    if (w.__TAURI_INTERNALS__?.invoke) {
      const picked = await w.__TAURI_INTERNALS__.invoke<string | null>(
        'pick_workspace_directory',
        { initialDir: initialDir?.trim() || null },
      );
      return picked && picked.trim() ? picked.trim() : null;
    }
  } catch {
    // ignore outside Tauri runtime
  }
  return null;
}

export async function revealPathInFileManager(path: string): Promise<boolean> {
  if (!isTauriDesktop() || !path.trim()) return false;
  try {
    const w = window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    };
    if (w.__TAURI_INTERNALS__?.invoke) {
      return Boolean(
        await w.__TAURI_INTERNALS__.invoke<boolean>('reveal_path_in_file_manager', { path }),
      );
    }
  } catch {
    // ignore outside Tauri runtime
  }
  return false;
}

export async function openPathInEditor(path: string, line?: number): Promise<boolean> {
  const clean = path.trim();
  if (!clean) return false;
  if (isTauriDesktop()) {
    try {
      const w = window as unknown as {
        __TAURI_INTERNALS__?: {
          invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
        };
      };
      if (w.__TAURI_INTERNALS__?.invoke) {
        return Boolean(
          await w.__TAURI_INTERNALS__.invoke<boolean>('open_path_in_editor', {
            path: clean,
            line: line && line > 0 ? line : null,
          }),
        );
      }
    } catch {
      // fall through to vscode:// scheme
    }
  }
  if (typeof window !== 'undefined') {
    const suffix = line && line > 0 ? `:${line}` : '';
    window.open(`vscode://file/${encodeURI(clean)}${suffix}`, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}

export interface DirectoryBrowserEntry {
  name: string;
  path: string;
  is_git_repo: boolean;
  is_symlink?: boolean;
}

export interface DriveRootEntry {
  label: string;
  path: string;
}

export interface QuickRootEntry {
  label: string;
  path: string;
}

export interface DirectoryBrowserListing {
  current_path: string;
  parent_path: string | null;
  quick_roots: QuickRootEntry[];
  drives?: DriveRootEntry[];
  entries: DirectoryBrowserEntry[];
}

export interface DirectoryCreateResult {
  path: string;
  created: boolean;
}

export interface PathStatResult {
  path: string;
  exists: boolean;
  is_dir: boolean;
  is_git_repo: boolean;
  is_symlink: boolean;
}

async function callLocalFileEndpoint<T>(
  devPath: string,
  runtimePath: string,
  payload: Record<string, unknown>,
  notExposedHint: string,
): Promise<T> {
  const cfg = getConnectionConfig();
  const defaults = getDefaultConnectionConfig();
  const reqBody = JSON.stringify(payload);
  const tryFetch = async (url: string, timeoutMs = 5000) =>
    fetchJsonWithTimeout<T>(url, { method: 'POST', body: reqBody }, timeoutMs);

  const isDevServer = Boolean(
    typeof import.meta !== 'undefined' &&
      (import.meta as { env?: { DEV?: boolean } }).env?.DEV,
  );
  const canUseSameOrigin = typeof window !== 'undefined' && isDevServer && !isTauriDesktop();

  // In Vite dev mode (non-desktop), use same-origin middleware first (zero cross-port block)
  if (canUseSameOrigin) {
    try {
      return await tryFetch(devPath, 2500);
    } catch {
      // fall through to runtime endpoints
    }
  }

  let primaryErrMsg = '';
  try {
    return await tryFetch(`${cfg.localRuntimeUrl}${runtimePath}`);
  } catch (err) {
    primaryErrMsg = err instanceof Error ? err.message : String(err);
  }

  if (defaults.localRuntimeUrl && defaults.localRuntimeUrl !== cfg.localRuntimeUrl) {
    try {
      return await tryFetch(`${defaults.localRuntimeUrl}${runtimePath}`);
    } catch {
      // fall through to clean error below
    }
  }

  if (!canUseSameOrigin && typeof window !== 'undefined') {
    try {
      return await tryFetch(devPath, 2000);
    } catch {
      // ignore when not served with dev middleware
    }
  }

  if (primaryErrMsg.includes('HTTP 404')) {
    throw new Error(`HTTP 404 · ${cfg.localRuntimeUrl}${runtimePath} (${notExposedHint})`);
  }
  if (primaryErrMsg.includes(cfg.localRuntimeUrl)) {
    throw new Error(primaryErrMsg);
  }
  throw new Error(`${cfg.localRuntimeUrl} · ${primaryErrMsg}`);
}

export async function listLocalDirectories(
  path?: string,
  showHidden = false,
): Promise<DirectoryBrowserListing> {
  return callLocalFileEndpoint<DirectoryBrowserListing>(
    '/__mateone/list-dirs',
    '/v1/files/list-dirs',
    { path: path?.trim() || null, show_hidden: showHidden },
    'runtime version does not expose directory browsing',
  );
}

export async function createLocalDirectory(
  parentPath: string,
  name: string,
): Promise<DirectoryCreateResult> {
  return callLocalFileEndpoint<DirectoryCreateResult>(
    '/__mateone/mkdir',
    '/v1/files/mkdir',
    { parent_path: parentPath.trim(), name: name.trim() },
    'runtime version does not expose directory creation',
  );
}

export async function statLocalPath(path: string): Promise<PathStatResult> {
  return callLocalFileEndpoint<PathStatResult>(
    '/__mateone/stat',
    '/v1/files/stat',
    { path: path.trim() },
    'runtime version does not expose path stat',
  );
}

export interface SavedImageAttachment {
  path: string;
  name: string;
  mime_type: string;
  size_bytes: number;
}

export async function uploadImageAttachment(params: {
  name: string;
  mimeType: string;
  dataBase64: string;
}): Promise<SavedImageAttachment> {
  const cfg = getConnectionConfig();
  return fetchJsonWithTimeout<SavedImageAttachment>(
    `${cfg.localRuntimeUrl}/v1/files/attachments/image`,
    {
      method: 'POST',
      body: JSON.stringify({
        name: params.name,
        mime_type: params.mimeType,
        data_base64: params.dataBase64,
      }),
    },
    15000,
  );
}

async function pingLocalService(
  id: LocalServiceHealth['id'],
  label: string,
  baseUrl: string,
): Promise<LocalServiceHealth> {
  const t0 = performance.now();
  try {
    const data = await fetchJsonWithTimeout<{
      status?: string;
      service?: string;
      version?: string;
      active_sessions?: number;
      harnesses?: number;
      cwd?: string;
    }>(`${baseUrl}/health`, { method: 'GET' }, 2000);
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const ok = data.status === 'ok' || Boolean(data.service);
    const details =
      typeof data.active_sessions === 'number'
        ? `${data.active_sessions} sessions · ${data.harnesses ?? 0} harnesses`
        : data.service;
    return { id, label, url: baseUrl, ok, latencyMs, version: data.version, details };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    return {
      id,
      label,
      url: baseUrl,
      ok: false,
      latencyMs,
      error: err instanceof Error ? err.message : 'Unreachable',
    };
  }
}

export async function fetchRuntimeDefaultCwd(
  overrideCfg?: Partial<ConnectionConfig>,
): Promise<string | null> {
  const cfg = { ...getConnectionConfig(), ...overrideCfg };
  try {
    const data = await fetchJsonWithTimeout<{ cwd?: string }>(
      `${cfg.localRuntimeUrl}/health`,
      { method: 'GET' },
      2000,
    );
    const cwd = data.cwd?.trim();
    return cwd && cwd !== '.' ? cwd : null;
  } catch {
    return null;
  }
}

export async function probeLocalServices(
  overrideCfg?: Partial<ConnectionConfig>,
  opts?: { refresh?: boolean },
): Promise<LocalEngineProbeReport> {
  const cfg = { ...getConnectionConfig(), ...overrideCfg };
  const cliUrl = `${cfg.localRuntimeUrl}/v1/harnesses/local-cli${opts?.refresh ? '?refresh=true' : ''}`;
  const [bridge, runtime, relay, mcp, harnesses, desktop] = await Promise.all([
    pingLocalService('bridge', 'LLM Bridge', cfg.localBridgeUrl),
    pingLocalService('runtime', 'Agent Runtime', cfg.localRuntimeUrl),
    pingLocalService('relay', 'AgentNet Relay', cfg.localRelayUrl),
    pingLocalService('mcp', 'MCP Gateway', cfg.localMcpUrl),
    fetchJsonWithTimeout<LocalCliHarnessInfo[]>(cliUrl, { method: 'GET' }, 8000).catch(() => []),
    getDesktopRuntimeInfo(),
  ]);
  return {
    services: [bridge, runtime, relay, mcp],
    harnesses,
    desktop,
  };
}

function shouldPreferLocal(): boolean {
  return getConnectionConfig().mode !== 'backend';
}

export function shouldAllowBackendWorkspaceFallback(
  cfg: { mode: string },
  desktop: boolean = isTauriDesktop(),
): boolean {
  if (cfg.mode === 'local') return false;
  if (cfg.mode === 'backend') return true;
  // In Desktop hybrid mode, local filesystem paths must NEVER fall back to the
  // cloud backend (which rejects local workspace access with a scary red banner).
  return !desktop;
}

function isTransientLocalError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('econnrefused') ||
    msg.includes('abort')
  );
}

async function retryLocalOnce<T>(fn: () => Promise<T>, delayMs = 450): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isTransientLocalError(err)) throw err;
    await new Promise<void>((resolve) => {
      globalThis.setTimeout(resolve, delayMs);
    });
    return fn();
  }
}

export interface WorkspaceFuzzyMatch {
  relativePath: string;
  score: number;
}

export async function fuzzyFindWorkspaceFiles(
  root: string,
  query: string,
  limit = 14,
): Promise<WorkspaceFuzzyMatch[]> {
  const cfg = getConnectionConfig();
  const raw = await fetchJsonWithTimeout<Array<{ relative_path: string; score: number }>>(
    `${cfg.localRuntimeUrl}/v1/files/fuzzy`,
    {
      method: 'POST',
      body: JSON.stringify({ root, query, limit }),
    },
    4000,
  );
  return raw.map((item) => ({
    relativePath: item.relative_path,
    score: Number(item.score ?? 0),
  }));
}

export async function fetchWorkspaceTree(
  root: string,
  maxDepth = 4,
  maxEntries = 250,
): Promise<{ entries: WorkspaceFileEntry[]; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  if (shouldPreferLocal()) {
    try {
      const raw = await retryLocalOnce(() =>
        fetchJsonWithTimeout<
          Array<{ relative_path: string; name: string; is_dir: boolean; size_bytes: number }>
        >(
          `${cfg.localRuntimeUrl}/v1/files/tree`,
          {
            method: 'POST',
            body: JSON.stringify({ root, max_depth: maxDepth, max_entries: maxEntries }),
          },
          6000,
        ),
      );
      return {
        plane: 'local',
        entries: raw.map((e) => ({
          relativePath: e.relative_path,
          name: e.name,
          isDir: e.is_dir,
          sizeBytes: e.size_bytes,
        })),
      };
    } catch (err) {
      if (!shouldAllowBackendWorkspaceFallback(cfg)) throw err;
    }
  }

  const entries = await apiRequest<WorkspaceFileEntry[]>('/api/v1/workspace/files/tree', {
    method: 'POST',
    body: JSON.stringify({ root, maxDepth, maxEntries }),
  });
  return { plane: 'backend', entries };
}

export async function readWorkspaceFile(
  root: string,
  path: string,
  maxBytes = 128 * 1024,
): Promise<{ result: WorkspaceFileReadResult; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  if (shouldPreferLocal()) {
    try {
      const raw = await retryLocalOnce(() =>
        fetchJsonWithTimeout<{
          relative_path: string;
          content: string;
          size_bytes: number;
          truncated: boolean;
        }>(
          `${cfg.localRuntimeUrl}/v1/files/read`,
          {
            method: 'POST',
            body: JSON.stringify({ root, path, max_bytes: maxBytes }),
          },
          6000,
        ),
      );
      return {
        plane: 'local',
        result: {
          relativePath: raw.relative_path,
          content: raw.content,
          sizeBytes: raw.size_bytes,
          truncated: raw.truncated,
        },
      };
    } catch (err) {
      if (!shouldAllowBackendWorkspaceFallback(cfg)) throw err;
    }
  }

  const result = await apiRequest<WorkspaceFileReadResult>('/api/v1/workspace/files/read', {
    method: 'POST',
    body: JSON.stringify({ root, path, maxBytes }),
  });
  return { plane: 'backend', result };
}

export function buildRawWorkspaceFileUrl(
  root: string,
  path: string,
  cacheBust?: number,
  download?: boolean,
): string {
  const cfg = getConnectionConfig();
  const base = cfg.localRuntimeUrl.replace(/\/+$/, '');
  const qs = new URLSearchParams({ root, path });
  if (cacheBust !== undefined && cacheBust > 0) {
    qs.set('_v', String(cacheBust));
  }
  if (download) {
    qs.set('download', 'true');
  }
  return `${base}/v1/files/raw?${qs.toString()}`;
}

export async function openWorkspaceFileNative(
  root: string,
  path: string,
  reveal = false,
): Promise<{ ok: boolean; path: string; revealed: boolean }> {
  const cfg = getConnectionConfig();
  return fetchJsonWithTimeout<{ ok: boolean; path: string; revealed: boolean }>(
    `${cfg.localRuntimeUrl}/v1/files/open-native`,
    {
      method: 'POST',
      body: JSON.stringify({ root, path, reveal }),
    },
    6000,
  );
}

export async function fetchGitContext(
  repoDir: string,
): Promise<{ info: WorkspaceGitContextInfo; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  if (shouldPreferLocal()) {
    try {
      const raw = await retryLocalOnce(() =>
        fetchJsonWithTimeout<{
          repo_root: string;
          branch: string;
          head_commit: string;
          dirty: boolean;
          changed_files: string[];
        }>(
          `${cfg.localRuntimeUrl}/v1/git/context`,
          {
            method: 'POST',
            body: JSON.stringify({ repo_dir: repoDir }),
          },
          3000,
        ),
      );
      return {
        plane: 'local',
        info: {
          repoRoot: raw.repo_root,
          branch: raw.branch,
          headCommit: raw.head_commit,
          dirty: raw.dirty,
          changedFiles: raw.changed_files ?? [],
        },
      };
    } catch (err) {
      if (!shouldAllowBackendWorkspaceFallback(cfg)) throw err;
    }
  }

  const info = await apiRequest<WorkspaceGitContextInfo>('/api/v1/workspace/git/context', {
    method: 'POST',
    body: JSON.stringify({ repoDir }),
  });
  return { plane: 'backend', info };
}

export async function fetchGitDiff(
  repoDir: string,
  staged: boolean,
): Promise<{ result: WorkspaceGitDiffResult; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  if (shouldPreferLocal()) {
    try {
      const raw = await retryLocalOnce(() =>
        fetchJsonWithTimeout<{ diff: string }>(
          `${cfg.localRuntimeUrl}/v1/git/diff`,
          {
            method: 'POST',
            body: JSON.stringify({ repo_dir: repoDir, staged }),
          },
          6000,
        ),
      );
      return {
        plane: 'local',
        result: {
          repoRoot: repoDir,
          staged,
          diffText: raw.diff ?? '',
        },
      };
    } catch (err) {
      if (!shouldAllowBackendWorkspaceFallback(cfg)) throw err;
    }
  }

  const result = await apiRequest<WorkspaceGitDiffResult>('/api/v1/workspace/git/diff', {
    method: 'POST',
    body: JSON.stringify({ repoDir, staged }),
  });
  return { plane: 'backend', result };
}

export async function execWorkspaceCommand(
  root: string,
  command: string,
  timeoutSecs = 15,
): Promise<{ result: WorkspaceShellExecResult; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  if (shouldPreferLocal()) {
    try {
      const raw = await retryLocalOnce(() =>
        fetchJsonWithTimeout<WorkspaceShellExecResult>(
          `${cfg.localRuntimeUrl}/v1/workspace/exec`,
          {
            method: 'POST',
            body: JSON.stringify({ root, command, timeoutSecs }),
          },
          (timeoutSecs + 2) * 1000,
        ),
      );
      return {
        plane: 'local',
        result: {
          ...raw,
          blockedReason: raw.blockedReason ?? null,
        },
      };
    } catch (err) {
      if (!shouldAllowBackendWorkspaceFallback(cfg)) throw err;
    }
  }

  const result = await apiRequest<WorkspaceShellExecResult>('/api/v1/workspace/exec', {
    method: 'POST',
    body: JSON.stringify({ root, command, timeoutSecs }),
  });
  return { plane: 'backend', result };
}

interface BridgeDiscoveredModelRaw {
  id: string;
  displayName?: string;
  display_name?: string;
  runtime: string;
  baseUrl?: string;
  base_url?: string;
  sizeBytes?: number | null;
  size_bytes?: number | null;
  parameterSize?: string | null;
  parameter_size?: string | null;
  ownedBy?: string | null;
  owned_by?: string | null;
  magpieLabel?: string | null;
  magpie_label?: string | null;
  discoveredName?: string | null;
  discovered_name?: string | null;
  supplierLabel?: string | null;
  supplier_label?: string | null;
  opaqueModelId?: boolean;
  opaque_model_id?: boolean;
  contextWindow?: number | null;
  context_window?: number | null;
  maxOutputTokens?: number | null;
  max_output_tokens?: number | null;
  supportsVision?: boolean | null;
  supports_vision?: boolean | null;
  supportsTools?: boolean | null;
  supports_tools?: boolean | null;
  supportsReasoning?: boolean | null;
  supports_reasoning?: boolean | null;
  supportedEfforts?: string[] | null;
  supported_efforts?: string[] | null;
  nativeProtocol?: string | null;
  native_protocol?: string | null;
  inputCostPerMtok?: number | null;
  input_cost_per_mtok?: number | null;
  outputCostPerMtok?: number | null;
  output_cost_per_mtok?: number | null;
  cacheReadCostPerMtok?: number | null;
  cache_read_cost_per_mtok?: number | null;
  cacheWriteCostPerMtok?: number | null;
  cache_write_cost_per_mtok?: number | null;
}

function normalizeBridgeModels(models: BridgeDiscoveredModelRaw[] | undefined) {
  return (models ?? []).map((m) => ({
    id: m.id,
    displayName: m.displayName ?? m.display_name ?? m.id,
    runtime: m.runtime,
    baseUrl: m.baseUrl ?? m.base_url ?? '',
    sizeBytes: m.sizeBytes ?? m.size_bytes ?? null,
    parameterSize: m.parameterSize ?? m.parameter_size ?? null,
    ownedBy: m.ownedBy ?? m.owned_by ?? null,
    magpieLabel: m.magpieLabel ?? m.magpie_label ?? null,
    discoveredName: m.discoveredName ?? m.discovered_name ?? null,
    supplierLabel: m.supplierLabel ?? m.supplier_label ?? null,
    opaqueModelId: Boolean(m.opaqueModelId ?? m.opaque_model_id ?? false),
    contextWindow: m.contextWindow ?? m.context_window ?? null,
    maxOutputTokens: m.maxOutputTokens ?? m.max_output_tokens ?? null,
    supportsVision: m.supportsVision ?? m.supports_vision ?? null,
    supportsTools: m.supportsTools ?? m.supports_tools ?? null,
    supportsReasoning: m.supportsReasoning ?? m.supports_reasoning ?? null,
    supportedEfforts: m.supportedEfforts ?? m.supported_efforts ?? null,
    nativeProtocol: m.nativeProtocol ?? m.native_protocol ?? null,
    inputCostPerMtok: m.inputCostPerMtok ?? m.input_cost_per_mtok ?? null,
    outputCostPerMtok: m.outputCostPerMtok ?? m.output_cost_per_mtok ?? null,
    cacheReadCostPerMtok: m.cacheReadCostPerMtok ?? m.cache_read_cost_per_mtok ?? null,
    cacheWriteCostPerMtok: m.cacheWriteCostPerMtok ?? m.cache_write_cost_per_mtok ?? null,
  }));
}

export async function discoverLocalModelsDualPlane(
  overrideBridgeUrl?: string,
  extraEndpoints?: Array<{ runtime: string; baseUrl: string }>,
): Promise<{ report: LocalDiscoveryReport; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  const bridgeUrl = overrideBridgeUrl || cfg.localBridgeUrl;
  if (shouldPreferLocal()) {
    try {
      const hasExtra = Boolean(extraEndpoints && extraEndpoints.length > 0);
      const discoveryUrl = `${bridgeUrl}/v1/discovery/local`;
      const raw = await fetchJsonWithTimeout<{
        endpoints?: Array<{
          runtime: string;
          baseUrl?: string;
          base_url?: string;
          reachable: boolean;
          modelCount?: number;
          model_count?: number;
        }>;
        models?: BridgeDiscoveredModelRaw[];
      }>(
        discoveryUrl,
        hasExtra
          ? {
              method: 'POST',
              body: JSON.stringify({ endpoints: extraEndpoints }),
            }
          : { method: 'GET' },
        6000,
      );

      return {
        plane: 'local',
        report: {
          endpoints: (raw.endpoints ?? []).map((ep) => ({
            runtime: ep.runtime,
            baseUrl: ep.baseUrl ?? ep.base_url ?? '',
            reachable: ep.reachable,
            modelCount: ep.modelCount ?? ep.model_count ?? 0,
          })),
          models: normalizeBridgeModels(raw.models),
        },
      };
    } catch (err) {
      if (cfg.mode === 'local') {
        return { plane: 'local', report: { endpoints: [], models: [] } };
      }
      // Fall back to Java control plane in hybrid mode when local bridge isn't reachable
      void err;
    }
  }

  const report = await apiRequest<{
    endpoints?: Array<{
      runtime: string;
      baseUrl: string;
      reachable: boolean;
      modelCount: number;
    }>;
    models?: BridgeDiscoveredModelRaw[];
  }>('/api/v1/models/discovery/local');
  return {
    plane: 'backend',
    report: {
      endpoints: report.endpoints ?? [],
      models: normalizeBridgeModels(report.models),
    },
  };
}

export async function probeProviderDualPlane(params: {
  providerId?: string;
  baseUrl: string;
  apiKey?: string;
  protocol?: string;
}): Promise<{ result: ProbeProviderResult; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  if (shouldUseLocalWorkspaceStore() || (shouldPreferLocal() && isLoopbackUrl(params.baseUrl))) {
    try {
      const raw = await fetchJsonWithTimeout<{
        reachable: boolean;
        detectedProtocol?: string;
        detected_protocol?: string;
        statusCode?: number | null;
        status_code?: number | null;
        modelsCount?: number;
        models_count?: number;
        isMagpie?: boolean;
        is_magpie?: boolean;
        models?: BridgeDiscoveredModelRaw[];
      }>(
        `${cfg.localBridgeUrl}/v1/providers/probe`,
        {
          method: 'POST',
          body: JSON.stringify({
            baseUrl: params.baseUrl,
            apiKey: params.apiKey || '',
            protocol: params.protocol,
          }),
        },
        4000,
      );
      return {
        plane: 'local',
        result: {
          reachable: raw.reachable,
          detectedProtocol: raw.detectedProtocol ?? raw.detected_protocol ?? 'openai-chat',
          statusCode: raw.statusCode ?? raw.status_code ?? null,
          modelsCount: raw.modelsCount ?? raw.models_count ?? 0,
          isMagpie: Boolean(raw.isMagpie ?? raw.is_magpie),
          models: normalizeBridgeModels(raw.models),
        },
      };
    } catch (err) {
      if (cfg.mode === 'local') throw err;
    }
  }

  const result = await apiRequest<ProbeProviderResult>('/api/v1/models/providers/probe', {
    method: 'POST',
    body: JSON.stringify({
      providerId: params.providerId,
      baseUrl: params.baseUrl,
      apiKey: params.apiKey,
      protocol: params.protocol,
    }),
  });
  return { plane: 'backend', result };
}

export interface LocalCliStatusEvent {
  stage: string;
  message: string;
  detail?: string | null;
}

export interface LocalCliToolOutputDeltaEvent {
  toolCallId: string;
  delta: string;
}

export interface LocalStreamTurnCallbacks {
  onStart?: (meta: { turnId: string; harness: string; binary: string; pid: number }) => void;
  onStatus?: (ev: LocalCliStatusEvent) => void;
  onThinking?: (delta: string) => void;
  onToolCall?: (ev: { toolCallId: string; toolName: string; inputPreview: string }) => void;
  onToolOutputDelta?: (ev: LocalCliToolOutputDeltaEvent) => void;
  onToolResult?: (ev: {
    toolCallId: string;
    toolName: string;
    outputPreview: string;
    isError: boolean;
  }) => void;
  onPermissionRequest?: (ev: PendingPermissionItem) => void;
  onPermissionResolved?: (ev: {
    requestId: string;
    decision: string;
    optionId?: string | null;
  }) => void;
  onUsageUpdate?: (ev: { inputTokens: number; outputTokens: number }) => void;
  onTurnChangeSet?: (ev: TurnChangeSetItem) => void;
  onDelta?: (delta: string) => void;
}

export interface LocalCliTurnSummary {
  turnId: string;
  harness: string;
  finalText: string;
  externalSessionId?: string | null;
  inputTokens: number;
  outputTokens: number;
  resolvedModel?: string | null;
  durationMs: number;
  exitCode: number;
  interrupted?: boolean;
}

const prewarmCooldownByKey = new Map<string, number>();

export function prewarmCodexAppServer(params: {
  cwd: string;
  binaryPath?: string;
  credentialMode?: 'native' | 'bridge' | 'custom';
  baseUrl?: string;
  apiKey?: string;
}): void {
  if (typeof fetch !== 'function') return;
  const cwd = params.cwd.trim();
  if (!cwd) return;
  const key = `${cwd}::${params.credentialMode ?? 'native'}::${params.baseUrl ?? ''}::${params.binaryPath ?? ''}`;
  const now = Date.now();
  const lastAt = prewarmCooldownByKey.get(key) ?? 0;
  if (now - lastAt < 60_000) return;
  prewarmCooldownByKey.set(key, now);

  const cfg = getConnectionConfig();
  void fetch(`${cfg.localRuntimeUrl}/v1/cli/codex/prewarm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cwd,
      binaryPath: params.binaryPath?.trim() || undefined,
      credentialMode: params.credentialMode ?? 'native',
      baseUrl: params.baseUrl,
      apiKey: params.apiKey,
    }),
  }).catch(() => {
    // Ignore offline/startup errors — next turn will spawn lazily.
  });
}

export async function cancelLocalCliTurn(turnId: string): Promise<boolean> {
  const cfg = getConnectionConfig();
  try {
    const res = await fetchJsonWithTimeout<{ cancelled?: boolean }>(
      `${cfg.localRuntimeUrl}/v1/cli/turns/${encodeURIComponent(turnId)}/cancel`,
      { method: 'POST' },
      2500,
    );
    return Boolean(res.cancelled);
  } catch {
    return false;
  }
}

export interface CliImageAttachment {
  name?: string;
  mimeType?: string;
  path?: string;
  dataUrl?: string;
}

export async function streamLocalCliTurn(
  params: {
    harnessKind: string;
    cwd: string;
    prompt: string;
    sessionId?: string;
    interactivePermissions?: boolean;
    model?: string;
    permissionMode?: string;
    resumeSessionId?: string | null;
    credentialMode?: 'native' | 'bridge' | 'custom';
    baseUrl?: string;
    apiKey?: string;
    binaryPath?: string;
    reasoningEffort?: string | null;
    systemPrompt?: string;
    images?: CliImageAttachment[];
    signal?: AbortSignal;
  },
  callbacks: LocalStreamTurnCallbacks = {},
): Promise<LocalCliTurnSummary> {
  const cfg = getConnectionConfig();
  const normalizedEffort =
    params.reasoningEffort && params.reasoningEffort !== 'auto'
      ? params.reasoningEffort
      : undefined;
  const res = await fetch(`${cfg.localRuntimeUrl}/v1/cli/turns/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({
      harnessKind: params.harnessKind,
      cwd: params.cwd,
      prompt: params.prompt,
      sessionId: params.sessionId,
      interactivePermissions: params.interactivePermissions ?? true,
      model: params.model,
      permissionMode: params.permissionMode,
      resumeSessionId: params.resumeSessionId ?? undefined,
      credentialMode: params.credentialMode ?? 'native',
      baseUrl: params.baseUrl,
      apiKey: params.apiKey,
      binaryPath: params.binaryPath?.trim() || undefined,
      ...(normalizedEffort ? { reasoningEffort: normalizedEffort } : {}),
      ...(params.systemPrompt?.trim() ? { systemPrompt: params.systemPrompt.trim() } : {}),
      ...(params.images && params.images.length > 0 ? { images: params.images } : {}),
    }),
    signal: params.signal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`Local CLI stream failed (HTTP ${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let currentEvent = 'message';
  let summary: LocalCliTurnSummary | null = null;
  let accumulated = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

    let idx: number;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const frame = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const dataLines: string[] = [];
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) continue;
      const raw = dataLines.join('\n');
      try {
        const payload = JSON.parse(raw) as Record<string, unknown>;
        const evType = (typeof payload.type === 'string' ? payload.type : currentEvent).toLowerCase();
        if (evType === 'start') {
          callbacks.onStart?.({
            turnId: String(payload.turn_id ?? ''),
            harness: String(payload.harness ?? params.harnessKind),
            binary: String(payload.binary ?? ''),
            pid: Number(payload.pid ?? 0),
          });
        } else if (evType === 'status' && typeof payload.message === 'string') {
          callbacks.onStatus?.({
            stage: String(payload.stage ?? 'info'),
            message: payload.message,
            detail: typeof payload.detail === 'string' ? payload.detail : null,
          });
        } else if (evType === 'thinking' && typeof payload.delta === 'string') {
          callbacks.onThinking?.(payload.delta);
        } else if (evType === 'tool_call') {
          callbacks.onToolCall?.({
            toolCallId: String(payload.tool_call_id ?? ''),
            toolName: String(payload.tool_name ?? 'tool'),
            inputPreview: String(payload.input_preview ?? ''),
          });
        } else if (evType === 'tool_output_delta' && typeof payload.delta === 'string') {
          callbacks.onToolOutputDelta?.({
            toolCallId: String(payload.tool_call_id ?? payload.toolCallId ?? ''),
            delta: payload.delta,
          });
        } else if (evType === 'tool_result') {
          callbacks.onToolResult?.({
            toolCallId: String(payload.tool_call_id ?? ''),
            toolName: String(payload.tool_name ?? 'tool'),
            outputPreview: String(payload.output_preview ?? ''),
            isError: Boolean(payload.is_error),
          });
        } else if (evType === 'permission_request') {
          callbacks.onPermissionRequest?.(normalizePermissionItem(payload));
        } else if (evType === 'permission_resolved') {
          callbacks.onPermissionResolved?.({
            requestId: String(payload.request_id ?? payload.requestId ?? ''),
            decision: String(payload.decision ?? 'allow_once'),
            optionId:
              typeof payload.option_id === 'string'
                ? payload.option_id
                : typeof payload.optionId === 'string'
                  ? payload.optionId
                  : null,
          });
        } else if (evType === 'usage_update') {
          callbacks.onUsageUpdate?.({
            inputTokens: Number(payload.input_tokens ?? payload.inputTokens ?? 0),
            outputTokens: Number(payload.output_tokens ?? payload.outputTokens ?? 0),
          });
        } else if (evType === 'turn_change_set') {
          callbacks.onTurnChangeSet?.(normalizeTurnChangeSet(payload));
        } else if (evType === 'delta' && typeof payload.delta === 'string') {
          accumulated += payload.delta;
          callbacks.onDelta?.(payload.delta);
        } else if (evType === 'done') {
          const exitCode = Number(payload.exit_code ?? 0);
          summary = {
            turnId: String(payload.turn_id ?? ''),
            harness: String(payload.harness ?? params.harnessKind),
            finalText:
              typeof payload.final_text === 'string' && payload.final_text
                ? payload.final_text
                : accumulated,
            externalSessionId:
              typeof payload.external_session_id === 'string' ? payload.external_session_id : null,
            inputTokens: Number(payload.input_tokens ?? 0),
            outputTokens: Number(payload.output_tokens ?? 0),
            resolvedModel:
              typeof payload.resolved_model === 'string' && payload.resolved_model.trim()
                ? payload.resolved_model.trim()
                : typeof payload.resolvedModel === 'string' && payload.resolvedModel.trim()
                  ? payload.resolvedModel.trim()
                  : null,
            durationMs: Number(payload.duration_ms ?? 0),
            exitCode,
            interrupted: exitCode !== 0 || payload.interrupted === true,
          };
        } else if (evType === 'error') {
          throw new Error(String(payload.message ?? 'Local CLI execution failed'));
        }
      } catch (err) {
        if (err instanceof Error && err.message !== 'Unexpected end of JSON input') {
          throw err;
        }
      }
      currentEvent = 'message';
    }
  }

  return (
    summary ?? {
      turnId: 'clit_interrupted',
      harness: params.harnessKind,
      finalText: accumulated,
      externalSessionId: null,
      inputTokens: Math.max(1, Math.round(params.prompt.length / 4)),
      outputTokens: Math.max(1, Math.round(accumulated.length / 4)),
      durationMs: 0,
      exitCode: -1,
      interrupted: true,
    }
  );
}

export type ChatMessageContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export type ChatMessageContent = string | ChatMessageContentPart[];

function estimateMessageChars(content: ChatMessageContent): number {
  if (typeof content === 'string') return content.length;
  let total = 0;
  for (const part of content) {
    if (part.type === 'text') total += part.text.length;
    else total += 1024;
  }
  return total;
}

export async function streamLocalModelChat(params: {
  baseUrl: string;
  model: string;
  messages: Array<{ role: string; content: ChatMessageContent }>;
  apiKey?: string;
  protocol?: string;
  reasoningEffort?: string | null;
  signal?: AbortSignal;
  onThinking?: (delta: string) => void;
  onDelta?: (delta: string) => void;
}): Promise<{
  content: string;
  inputTokens: number;
  outputTokens: number;
  engine: string;
  interrupted?: boolean;
}> {
  const cfg = getConnectionConfig();
  const normalizedEffort =
    params.reasoningEffort && params.reasoningEffort !== 'auto'
      ? params.reasoningEffort
      : undefined;
  const cleanBase = params.baseUrl.trim().replace(/\/+$/, '');
  const upstreamBase = cleanBase.endsWith('/v1') ? cleanBase.slice(0, -3) : cleanBase;

  const targetProto =
    params.protocol === 'anthropic'
      ? 'anthropic'
      : params.protocol === 'openai-responses' || params.protocol === 'responses'
        ? 'openai-responses'
        : 'openai-chat';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-mateone-upstream-url': upstreamBase,
    'x-mateone-target-protocol': targetProto,
  };
  if (params.apiKey?.trim()) {
    const key = params.apiKey.trim();
    headers.Authorization = `Bearer ${key}`;
    if (targetProto === 'anthropic') {
      headers['x-api-key'] = key;
      headers['anthropic-version'] = '2023-06-01';
    }
  }

  const res = await fetch(`${cfg.localBridgeUrl}/v1/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: params.model,
      stream: true,
      messages: params.messages,
      ...(normalizedEffort ? { reasoning_effort: normalizedEffort } : {}),
    }),
    signal: params.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Local bridge HTTP ${res.status}`);
  }

  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('text/event-stream') || !res.body) {
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = json.choices?.[0]?.message?.content ?? '';
    if (content) params.onDelta?.(content);
    return {
      content,
      inputTokens: json.usage?.prompt_tokens ?? Math.max(1, Math.round(params.messages.reduce((sum, m) => sum + estimateMessageChars(m.content), 0) / 4)),
      outputTokens: json.usage?.completion_tokens ?? Math.max(1, Math.round(content.length / 4)),
      engine: 'rust-llm-bridge/local',
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let content = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let sawTerminal = false;

  const processFrame = (frame: string) => {
    let currentEvent = 'message';
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
        continue;
      }
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw) continue;
      if (raw === '[DONE]') {
        sawTerminal = true;
        continue;
      }
      let parsed: {
        error?: { message?: string; type?: string } | string;
        message?: string;
        choices?: Array<{
          delta?: { content?: string; reasoning?: string; reasoning_content?: string };
          message?: { content?: string };
          finish_reason?: string | null;
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      try {
        parsed = JSON.parse(raw) as typeof parsed;
      } catch {
        // skip malformed SSE JSON chunk
        continue;
      }
      if (parsed.choices?.[0]?.finish_reason != null) {
        sawTerminal = true;
      }
      if (parsed.error || currentEvent === 'error') {
        const errMsg =
          typeof parsed.error === 'string'
            ? parsed.error
            : parsed.error?.message || parsed.message || 'Local runtime upstream error';
        throw new Error(errMsg);
      }
      const reasoningDelta =
        parsed.choices?.[0]?.delta?.reasoning ??
        parsed.choices?.[0]?.delta?.reasoning_content ??
        '';
      if (reasoningDelta) {
        params.onThinking?.(reasoningDelta);
      }
      const delta =
        parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content ?? '';
      if (delta) {
        content += delta;
        params.onDelta?.(delta);
      }
      if (parsed.usage?.prompt_tokens) inputTokens = parsed.usage.prompt_tokens;
      if (parsed.usage?.completion_tokens) outputTokens = parsed.usage.completion_tokens;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

    let idx: number;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const frame = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      processFrame(frame);
    }
  }
  buf += decoder.decode().replace(/\r\n/g, '\n');
  if (buf.trim()) {
    processFrame(buf);
  }

  return {
    content,
    inputTokens: inputTokens || Math.max(1, Math.round(params.messages.map((m) => m.content).join('').length / 4)),
    outputTokens: outputTokens || Math.max(1, Math.round(content.length / 4)),
    engine: 'rust-llm-bridge/local',
    interrupted: !sawTerminal,
  };
}

export async function checkLocalCliUpdates(): Promise<CliUpdateCheckItem[]> {
  const cfg = getConnectionConfig();
  return fetchJsonWithTimeout<CliUpdateCheckItem[]>(
    `${cfg.localRuntimeUrl}/v1/harnesses/local-cli/check-updates`,
    { method: 'POST' },
    15_000,
  );
}

export async function runLocalCliUpdate(kind: string): Promise<CliUpdateRunResult> {
  const cfg = getConnectionConfig();
  return fetchJsonWithTimeout<CliUpdateRunResult>(
    `${cfg.localRuntimeUrl}/v1/harnesses/local-cli/${encodeURIComponent(kind)}/update`,
    { method: 'POST' },
    190_000,
  );
}

export async function checkDesktopAppUpdate(): Promise<DesktopAppUpdateInfo> {
  if (!isTauriDesktop()) {
    throw new Error('Auto-update is only available inside the MateOne Desktop app.');
  }
  const w = window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  };
  if (!w.__TAURI_INTERNALS__?.invoke) {
    throw new Error('Tauri runtime invoke bridge is unavailable.');
  }
  return w.__TAURI_INTERNALS__.invoke<DesktopAppUpdateInfo>('check_desktop_update');
}

export async function installDesktopAppUpdate(): Promise<DesktopAppUpdateInstallResult> {
  if (!isTauriDesktop()) {
    throw new Error('Auto-update is only available inside the MateOne Desktop app.');
  }
  const w = window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  };
  if (!w.__TAURI_INTERNALS__?.invoke) {
    throw new Error('Tauri runtime invoke bridge is unavailable.');
  }
  return w.__TAURI_INTERNALS__.invoke<DesktopAppUpdateInstallResult>('install_desktop_update');
}
