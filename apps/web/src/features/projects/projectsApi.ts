import { getConnectionConfig } from '../../lib/connection';
import type { ProjectKind } from '../apps/appsCatalog';

export interface ProjectTaskManifestDto {
  id: string;
  title: string;
  done: boolean;
  createdAt: number;
}

export interface ProjectManifestDto {
  id: string;
  name: string;
  kind: ProjectKind;
  summary: string;
  rootPath: string;
  appIds: string[];
  companionIds?: string[];
  tasks?: ProjectTaskManifestDto[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface EnsureGitResultDto {
  repoRoot: string;
  initializedNow: boolean;
  branch: string;
  headCommit: string;
  hasChanges: boolean;
  changedFilesCount: number;
}

export interface ScaffoldProjectResultDto {
  manifest: ProjectManifestDto;
  git: EnsureGitResultDto;
  createdFiles: string[];
}

export interface VersionCheckpointResultDto {
  committed: boolean;
  commitHash: string;
  shortHash: string;
  message: string;
  changedFilesCount: number;
  timestampMs: number;
}

export interface VersionHistoryEntryDto {
  commitHash: string;
  shortHash: string;
  title: string;
  timestampMs: number;
  changedFiles: string[];
  filesCount: number;
  isRollback: boolean;
}

export interface VersionDiffResultDto {
  commitHash: string;
  title: string;
  diffText: string;
  changedFiles: string[];
}

export interface VersionRollbackResultDto {
  safetySnapshotHash: string | null;
  restoredFromHash: string;
  newCommitHash: string;
  summary: string;
}

export interface ProjectDocItemDto {
  relPath: string;
  title: string;
  content: string;
  exists: boolean;
}

export interface SafeWorktreeMergeDto {
  merged: boolean;
  conflict: boolean;
  branch: string;
  targetBranch: string;
  cleanedUp: boolean;
  summary: string;
}

async function projectsFetch<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 10000,
): Promise<T> {
  const base = getConnectionConfig().localRuntimeUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}${path}`, {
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

export function fetchDefaultProjectsRoot(): Promise<{ defaultRoot: string }> {
  return projectsFetch<{ defaultRoot: string }>('/v1/projects/default-root');
}

export function discoverDiskProjects(baseDir?: string): Promise<ProjectManifestDto[]> {
  const qs = baseDir?.trim() ? `?${new URLSearchParams({ baseDir: baseDir.trim() }).toString()}` : '';
  return projectsFetch<ProjectManifestDto[]>(`/v1/projects/discover${qs}`, {}, 4000);
}

export function updateProjectManifestMeta(input: {
  root: string;
  name?: string;
  summary?: string;
  appIds?: string[];
  companionIds?: string[];
  tasks?: ProjectTaskManifestDto[];
}): Promise<ProjectManifestDto> {
  return projectsFetch<ProjectManifestDto>(
    '/v1/projects/manifest/update',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    4000,
  );
}

export function ensureProjectGit(
  root: string,
  initialMessage?: string,
): Promise<EnsureGitResultDto> {
  return projectsFetch<EnsureGitResultDto>('/v1/projects/ensure-git', {
    method: 'POST',
    body: JSON.stringify({ root, initialMessage }),
  });
}

export function scaffoldProject(input: {
  name: string;
  kind: ProjectKind;
  parentDir?: string;
  slug?: string;
  summary?: string;
  appIds?: string[];
  locale?: string;
}): Promise<ScaffoldProjectResultDto> {
  return projectsFetch<ScaffoldProjectResultDto>('/v1/projects/scaffold', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createProjectCheckpoint(
  root: string,
  message?: string,
): Promise<VersionCheckpointResultDto> {
  return projectsFetch<VersionCheckpointResultDto>('/v1/projects/version/checkpoint', {
    method: 'POST',
    body: JSON.stringify({ root, message }),
  });
}

export function listProjectVersionHistory(
  root: string,
  limit = 30,
): Promise<VersionHistoryEntryDto[]> {
  const qs = new URLSearchParams({ root, limit: String(limit) });
  return projectsFetch<VersionHistoryEntryDto[]>(`/v1/projects/version/history?${qs.toString()}`);
}

export function inspectProjectVersionDiff(
  root: string,
  commitHash?: string,
): Promise<VersionDiffResultDto> {
  return projectsFetch<VersionDiffResultDto>('/v1/projects/version/diff', {
    method: 'POST',
    body: JSON.stringify({ root, commitHash }),
  });
}

export function rollbackProjectToVersion(
  root: string,
  targetHash: string,
): Promise<VersionRollbackResultDto> {
  return projectsFetch<VersionRollbackResultDto>('/v1/projects/version/rollback', {
    method: 'POST',
    body: JSON.stringify({ root, targetHash }),
  });
}

export function listProjectDocs(root: string): Promise<ProjectDocItemDto[]> {
  return projectsFetch<ProjectDocItemDto[]>('/v1/projects/docs/list', {
    method: 'POST',
    body: JSON.stringify({ root }),
  });
}

export function writeProjectDoc(input: {
  root: string;
  relPath: string;
  content: string;
  autoCheckpoint?: boolean;
}): Promise<ProjectDocItemDto> {
  return projectsFetch<ProjectDocItemDto>('/v1/projects/docs/write', {
    method: 'POST',
    body: JSON.stringify({
      root: input.root,
      relPath: input.relPath,
      content: input.content,
      autoCheckpoint: input.autoCheckpoint !== false,
    }),
  });
}

export interface SavedDeliverableDto {
  relPath: string;
  fullPath: string;
  bytesWritten: number;
  checkpoint: VersionCheckpointResultDto | null;
}

export interface ProjectLaunchProfileDto {
  kind: 'web' | 'static' | 'native' | 'none';
  label: string;
  runtimeRequired: string | null;
  runtimeAvailable: boolean;
  entryFile: string | null;
  program: string | null;
  args: string[];
  defaultPort: number | null;
  serveDir: string | null;
}

export interface ProjectRuntimeStatusDto {
  root: string;
  running: boolean;
  managed: boolean;
  pid: number | null;
  port: number | null;
  url: string | null;
  startedAtMs: number | null;
  exitCode: number | null;
  logs: string[];
  profile: ProjectLaunchProfileDto;
}

export function fetchProjectRuntimeStatus(root: string): Promise<ProjectRuntimeStatusDto> {
  return projectsFetch<ProjectRuntimeStatusDto>('/v1/projects/runtime/status', {
    method: 'POST',
    body: JSON.stringify({ root }),
  });
}

export function startProjectRuntime(root: string, port?: number): Promise<ProjectRuntimeStatusDto> {
  return projectsFetch<ProjectRuntimeStatusDto>('/v1/projects/runtime/start', {
    method: 'POST',
    body: JSON.stringify({ root, port }),
  });
}

export function stopProjectRuntime(root: string): Promise<{ stopped: boolean; message: string }> {
  return projectsFetch<{ stopped: boolean; message: string }>('/v1/projects/runtime/stop', {
    method: 'POST',
    body: JSON.stringify({ root }),
  });
}

export interface ToolchainItemDto {
  id: string;
  displayName: string;
  purposeZh: string;
  purposeEn: string;
  installed: boolean;
  version: string | null;
  path: string | null;
  source: 'managed' | 'system' | null;
  canAutoInstall: boolean;
  installCommand: string | null;
  manualUrl: string;
}

export interface ToolchainsReportDto {
  platform: string;
  packageManager: string | null;
  managedRuntimeDir: string;
  items: ToolchainItemDto[];
}

export interface InstallToolchainResultDto {
  ok: boolean;
  id: string;
  item: ToolchainItemDto;
  output: string;
  error: string | null;
  manualUrl: string;
}

export function fetchToolchainsStatus(): Promise<ToolchainsReportDto> {
  return projectsFetch<ToolchainsReportDto>('/v1/toolchains/status');
}

export function installToolchain(id: string): Promise<InstallToolchainResultDto> {
  return projectsFetch<InstallToolchainResultDto>('/v1/toolchains/install', {
    method: 'POST',
    body: JSON.stringify({ id }),
  });
}

export function saveProjectDeliverable(input: {
  root: string;
  filename: string;
  content: string;
  autoCheckpoint?: boolean;
}): Promise<SavedDeliverableDto> {
  return projectsFetch<SavedDeliverableDto>('/v1/projects/deliverables/save', {
    method: 'POST',
    body: JSON.stringify({
      root: input.root,
      filename: input.filename,
      content: input.content,
      autoCheckpoint: input.autoCheckpoint !== false,
    }),
  });
}

export function mergeProjectWorktreeSafe(input: {
  repoDir: string;
  worktreePath: string;
  summary?: string;
  cleanup?: boolean;
}): Promise<SafeWorktreeMergeDto> {
  return projectsFetch<SafeWorktreeMergeDto>('/v1/projects/worktree/merge-safe', {
    method: 'POST',
    body: JSON.stringify({
      repoDir: input.repoDir,
      worktreePath: input.worktreePath,
      summary: input.summary,
      cleanup: input.cleanup !== false,
    }),
  });
}
