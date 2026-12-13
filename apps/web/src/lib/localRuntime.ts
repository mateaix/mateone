import { apiRequest } from './api';
import {
  getConnectionConfig,
  isLoopbackUrl,
  isTauriDesktop,
  type ConnectionConfig,
} from './connection';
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

export interface LocalCliHarnessInfo {
  kind: string;
  binary: string;
  available: boolean;
  version?: string | null;
}

export interface DesktopRuntimeInfo {
  isDesktop: boolean;
  platform: string;
  daemonManaged: boolean;
  daemonPid?: number | null;
  bridgePort: number;
  runtimePort: number;
  relayPort: number;
  mcpPort: number;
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

export async function probeLocalServices(
  overrideCfg?: Partial<ConnectionConfig>,
): Promise<LocalEngineProbeReport> {
  const cfg = { ...getConnectionConfig(), ...overrideCfg };
  const [bridge, runtime, relay, mcp, harnesses, desktop] = await Promise.all([
    pingLocalService('bridge', 'LLM Bridge', cfg.localBridgeUrl),
    pingLocalService('runtime', 'Agent Runtime', cfg.localRuntimeUrl),
    pingLocalService('relay', 'AgentNet Relay', cfg.localRelayUrl),
    pingLocalService('mcp', 'MCP Gateway', cfg.localMcpUrl),
    fetchJsonWithTimeout<LocalCliHarnessInfo[]>(
      `${cfg.localRuntimeUrl}/v1/harnesses/local-cli`,
      { method: 'GET' },
      2200,
    ).catch(() => []),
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

export async function fetchWorkspaceTree(
  root: string,
  maxDepth = 4,
  maxEntries = 250,
): Promise<{ entries: WorkspaceFileEntry[]; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  if (shouldPreferLocal()) {
    try {
      const raw = await fetchJsonWithTimeout<
        Array<{ relative_path: string; name: string; is_dir: boolean; size_bytes: number }>
      >(
        `${cfg.localRuntimeUrl}/v1/files/tree`,
        {
          method: 'POST',
          body: JSON.stringify({ root, max_depth: maxDepth, max_entries: maxEntries }),
        },
        3500,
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
      if (cfg.mode === 'local') throw err;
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
      const raw = await fetchJsonWithTimeout<{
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
        3500,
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
      if (cfg.mode === 'local') throw err;
    }
  }

  const result = await apiRequest<WorkspaceFileReadResult>('/api/v1/workspace/files/read', {
    method: 'POST',
    body: JSON.stringify({ root, path, maxBytes }),
  });
  return { plane: 'backend', result };
}

export async function fetchGitContext(
  repoDir: string,
): Promise<{ info: WorkspaceGitContextInfo; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  if (shouldPreferLocal()) {
    try {
      const raw = await fetchJsonWithTimeout<{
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
      if (cfg.mode === 'local') throw err;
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
      const raw = await fetchJsonWithTimeout<{ diff: string }>(
        `${cfg.localRuntimeUrl}/v1/git/diff`,
        {
          method: 'POST',
          body: JSON.stringify({ repo_dir: repoDir, staged }),
        },
        3500,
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
      if (cfg.mode === 'local') throw err;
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
      const raw = await fetchJsonWithTimeout<WorkspaceShellExecResult>(
        `${cfg.localRuntimeUrl}/v1/workspace/exec`,
        {
          method: 'POST',
          body: JSON.stringify({ root, command, timeoutSecs }),
        },
        (timeoutSecs + 2) * 1000,
      );
      return {
        plane: 'local',
        result: {
          ...raw,
          blockedReason: raw.blockedReason ?? null,
        },
      };
    } catch (err) {
      if (cfg.mode === 'local') throw err;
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
  contextWindow?: number | null;
  context_window?: number | null;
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
    contextWindow: m.contextWindow ?? m.context_window ?? null,
  }));
}

export async function discoverLocalModelsDualPlane(
  overrideBridgeUrl?: string,
): Promise<{ report: LocalDiscoveryReport; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  const bridgeUrl = overrideBridgeUrl || cfg.localBridgeUrl;
  if (shouldPreferLocal()) {
    try {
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
      }>(`${bridgeUrl}/v1/discovery/local`, { method: 'GET' }, 3000);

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

  const report = await apiRequest<LocalDiscoveryReport>('/api/v1/models/discovery/local');
  return { plane: 'backend', report };
}

export async function probeProviderDualPlane(params: {
  providerId?: string;
  baseUrl: string;
  apiKey?: string;
  protocol?: string;
}): Promise<{ result: ProbeProviderResult; plane: ExecutionPlane }> {
  const cfg = getConnectionConfig();
  if (shouldPreferLocal() && isLoopbackUrl(params.baseUrl)) {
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
