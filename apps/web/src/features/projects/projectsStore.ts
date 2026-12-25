import type { ProjectKind } from '../apps/appsCatalog';
import {
  discoverDiskProjects,
  updateProjectManifestMeta,
  type ProjectManifestDto,
  type ProjectTaskManifestDto,
} from './projectsApi';
import { setExplicitPureChatMode } from '../workspace/directoryBrowseAdapter';
import { normalizeExtraDirPath } from '../workspace/extraDirsStore';
import {
  isFavoriteWorkspaceRoot,
  toggleFavoriteWorkspaceRoot,
} from '../workspace/workspaceProjectsStore';
import { trustWorkspace } from '../workspace/workspaceTrust';
import { WORKSPACE_ROOT_STORAGE_KEY } from '../workspace/workspaceTypes';

export const MANAGED_PROJECTS_KEY = 'mateone.projects.v1';
export const DISMISSED_PROJECTS_KEY = 'mateone.projects.dismissed.v1';
export const PROJECTS_UPDATED_EVENT = 'mateone:projects-updated';
export const WORKSPACE_PURE_CHAT_RESET_EVENT = 'mateone:workspace-reset-pure-chat';
export const WORKSPACE_SWITCH_ROOT_EVENT = 'mateone:workspace-switch-root';

function readDismissedProjectRoots(): Set<string> {
  const storage = getSafeStorage();
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(DISMISSED_PROJECTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed
        .filter((x): x is string => typeof x === 'string')
        .map((x) => normalizeExtraDirPath(x))
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
}

function writeDismissedProjectRoots(roots: Set<string>): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(DISMISSED_PROJECTS_KEY, JSON.stringify(Array.from(roots).slice(-64)));
  } catch {
    // ignore storage errors
  }
}

export function friendlyIsolatedCopyName(rawBranchOrSlug: string | null | undefined, fallbackPath?: string): string {
  const cleaned = (rawBranchOrSlug ?? '')
    .trim()
    .replace(/^refs\/heads\//, '')
    .replace(/^mateone\//, '');
  if (cleaned) return cleaned;
  const parts = (fallbackPath ?? '').replace(/\/+$/, '').split('/').filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

export function requestWorkspaceRootSwitch(nextRoot: string): void {
  const clean = nextRoot.trim();
  if (!clean) return;
  setActiveProjectRoot(clean);
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(WORKSPACE_SWITCH_ROOT_EVENT, { detail: { rootPath: clean } }));
  }
}

export interface ProjectTaskItem {
  id: string;
  title: string;
  done: boolean;
  createdAt: number;
}

export interface ManagedProject {
  id: string;
  name: string;
  rootPath: string;
  kind: ProjectKind;
  summary: string;
  appIds: string[];
  companionIds: string[];
  tasks: ProjectTaskItem[];
  createdAt: number;
  updatedAt: number;
  lastActiveAt: number;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as { localStorage?: Storage }).localStorage ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

function emitProjectsUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(PROJECTS_UPDATED_EVENT));
  }
}

function writeAll(next: ManagedProject[]): ManagedProject[] {
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(MANAGED_PROJECTS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  emitProjectsUpdated();
  return next;
}

export function readManagedProjects(): ManagedProject[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(MANAGED_PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ManagedProject => {
        if (!item || typeof item !== 'object') return false;
        const row = item as Partial<ManagedProject>;
        return (
          typeof row.id === 'string' &&
          typeof row.name === 'string' &&
          typeof row.rootPath === 'string' &&
          row.rootPath.trim().length > 0
        );
      })
      .map((item) => ({
        ...item,
        appIds: Array.isArray(item.appIds) ? item.appIds : [],
        companionIds: Array.isArray(item.companionIds) ? item.companionIds : [],
        tasks: Array.isArray(item.tasks) ? item.tasks : [],
        summary: typeof item.summary === 'string' ? item.summary : '',
        createdAt: Number(item.createdAt) || Date.now(),
        updatedAt: Number(item.updatedAt) || Date.now(),
        lastActiveAt: Number(item.lastActiveAt) || Number(item.updatedAt) || Date.now(),
      }))
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  } catch {
    return [];
  }
}

export function extractProjectWorktreeInfo(
  rootPath: string | null | undefined,
): { projectRoot: string; worktreeSlug: string } | null {
  const norm = normalizeExtraDirPath(rootPath ?? '');
  if (!norm || norm === '.') return null;
  const match = norm.match(/^(.+?)\/\.mateone-worktrees\/([^/]+)(?:\/.*)?$/);
  if (!match) return null;
  return {
    projectRoot: match[1],
    worktreeSlug: match[2],
  };
}

export function findProjectByRootPath(rootPath: string | null | undefined): ManagedProject | null {
  const target = normalizeExtraDirPath(rootPath ?? '');
  if (!target || target === '.') return null;
  const projects = readManagedProjects();
  const exact = projects.find((p) => normalizeExtraDirPath(p.rootPath) === target);
  if (exact) return exact;
  const wtInfo = extractProjectWorktreeInfo(target);
  if (!wtInfo) return null;
  return projects.find((p) => normalizeExtraDirPath(p.rootPath) === wtInfo.projectRoot) ?? null;
}

export function upsertManagedProject(
  input: Omit<ManagedProject, 'createdAt' | 'updatedAt' | 'lastActiveAt'> &
    Partial<Pick<ManagedProject, 'createdAt' | 'updatedAt' | 'lastActiveAt'>>,
): ManagedProject {
  const now = Date.now();
  const current = readManagedProjects();
  const normRoot = normalizeExtraDirPath(input.rootPath);
  const existing = current.find(
    (p) => p.id === input.id || normalizeExtraDirPath(p.rootPath) === normRoot,
  );
  const nextItem: ManagedProject = {
    id: existing?.id ?? input.id,
    name: input.name.trim(),
    rootPath: input.rootPath.trim(),
    kind: input.kind,
    summary: input.summary.trim(),
    appIds: Array.from(new Set(input.appIds)).slice(0, 8),
    companionIds: Array.from(new Set(input.companionIds)).slice(0, 12),
    tasks: input.tasks ?? existing?.tasks ?? [],
    createdAt: existing?.createdAt ?? input.createdAt ?? now,
    updatedAt: now,
    lastActiveAt: input.lastActiveAt ?? now,
  };
  const next = [
    nextItem,
    ...current.filter((p) => p.id !== nextItem.id && normalizeExtraDirPath(p.rootPath) !== normRoot),
  ];
  const dismissed = readDismissedProjectRoots();
  if (dismissed.delete(normRoot)) {
    writeDismissedProjectRoots(dismissed);
  }
  writeAll(next);
  syncProjectManifestToDisk(nextItem);
  return nextItem;
}

function syncProjectManifestToDisk(project: ManagedProject): void {
  if (typeof fetch !== 'function' || !project.rootPath?.trim() || project.rootPath.trim() === '.') {
    return;
  }
  void updateProjectManifestMeta({
    root: project.rootPath,
    name: project.name,
    summary: project.summary,
    appIds: project.appIds,
    companionIds: project.companionIds,
    tasks: project.tasks,
  }).catch(() => {
    // non-scaffolded directories or offline runtime safely ignored
  });
}

function normalizeManifestTasks(raw: unknown): ProjectTaskManifestDto[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is ProjectTaskManifestDto => {
      if (!item || typeof item !== 'object') return false;
      const t = item as Partial<ProjectTaskManifestDto>;
      return typeof t.id === 'string' && typeof t.title === 'string' && t.id.trim().length > 0 && t.title.trim().length > 0;
    })
    .map((t) => ({
      id: t.id.trim(),
      title: t.title.trim().slice(0, 120),
      done: Boolean(t.done),
      createdAt: Number(t.createdAt) || Date.now(),
    }))
    .slice(0, 200);
}

export function mergeDiscoveredProjects(
  manifests: readonly ProjectManifestDto[],
): ManagedProject[] {
  const current = readManagedProjects();
  if (!Array.isArray(manifests) || manifests.length === 0) return current;
  const dismissed = readDismissedProjectRoots();
  const next = [...current];
  let changed = false;

  for (const m of manifests) {
    if (!m || typeof m.rootPath !== 'string' || !m.rootPath.trim()) continue;
    const normRoot = normalizeExtraDirPath(m.rootPath);
    if (!normRoot || dismissed.has(normRoot)) continue;
    const idx = next.findIndex(
      (p) => normalizeExtraDirPath(p.rootPath) === normRoot || (m.id && p.id === m.id),
    );
    if (idx >= 0) {
      const existing = next[idx];
      const nextSummary = existing.summary.trim() ? existing.summary : (m.summary ?? '').trim();
      const nextAppIds: string[] =
        existing.appIds.length > 0
          ? existing.appIds
          : Array.isArray(m.appIds)
            ? Array.from(new Set<string>(m.appIds.filter((x: unknown): x is string => typeof x === 'string'))).slice(0, 8)
            : [];
      const nextRootPath = m.rootPath.trim();
      const diskTasks = normalizeManifestTasks(m.tasks);
      const diskCompanions = Array.isArray(m.companionIds)
        ? Array.from(new Set<string>(m.companionIds.filter((x: unknown): x is string => typeof x === 'string'))).slice(0, 24)
        : [];
      const nextTasks = existing.tasks.length > 0 ? existing.tasks : diskTasks;
      const nextCompanions =
        existing.companionIds.length > 0 ? existing.companionIds : diskCompanions;
      if (
        nextSummary !== existing.summary ||
        nextAppIds.length !== existing.appIds.length ||
        nextTasks.length !== existing.tasks.length ||
        nextCompanions.length !== existing.companionIds.length ||
        normalizeExtraDirPath(nextRootPath) !== normalizeExtraDirPath(existing.rootPath)
      ) {
        next[idx] = {
          ...existing,
          rootPath: nextRootPath,
          summary: nextSummary,
          appIds: nextAppIds,
          tasks: nextTasks,
          companionIds: nextCompanions,
        };
        changed = true;
      }
      continue;
    }
    const createdAt = Number(m.createdAtMs) || Date.now();
    const updatedAt = Number(m.updatedAtMs) || createdAt;
    next.push({
      id: m.id?.trim() || `prj_${Math.random().toString(36).slice(2, 10)}`,
      name: m.name?.trim() || normRoot.split('/').filter(Boolean).pop() || 'Project',
      rootPath: m.rootPath.trim(),
      kind: m.kind || 'content',
      summary: (m.summary ?? '').trim(),
      appIds: Array.isArray(m.appIds)
        ? Array.from(new Set<string>(m.appIds.filter((x: unknown): x is string => typeof x === 'string'))).slice(0, 8)
        : [],
      companionIds: Array.isArray(m.companionIds)
        ? Array.from(new Set<string>(m.companionIds.filter((x: unknown): x is string => typeof x === 'string'))).slice(0, 24)
        : [],
      tasks: normalizeManifestTasks(m.tasks),
      createdAt,
      updatedAt,
      lastActiveAt: updatedAt,
    });
    changed = true;
  }

  if (changed) {
    next.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
    return writeAll(next);
  }
  return current;
}

let inFlightDiscoverPromise: Promise<ManagedProject[]> | null = null;
let lastDiscoverAtMs = 0;

export function hydrateDiscoveredProjects(opts?: { force?: boolean }): Promise<ManagedProject[]> {
  if (typeof fetch !== 'function') return Promise.resolve(readManagedProjects());
  if (inFlightDiscoverPromise) return inFlightDiscoverPromise;
  if (!opts?.force && lastDiscoverAtMs > 0 && Date.now() - lastDiscoverAtMs < 10_000) {
    return Promise.resolve(readManagedProjects());
  }
  inFlightDiscoverPromise = discoverDiskProjects()
    .then((manifests) => {
      lastDiscoverAtMs = Date.now();
      return mergeDiscoveredProjects(manifests);
    })
    .catch(() => readManagedProjects())
    .finally(() => {
      inFlightDiscoverPromise = null;
    });
  return inFlightDiscoverPromise;
}

export function clearActiveWorkspaceToPureChat(): void {
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(WORKSPACE_ROOT_STORAGE_KEY, '.');
    } catch {
      // ignore storage errors
    }
  }
  setExplicitPureChatMode(true);
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(WORKSPACE_PURE_CHAT_RESET_EVENT));
  }
}

export function deleteManagedProject(projectId: string): ManagedProject[] {
  const current = readManagedProjects();
  const doomed = current.find((p) => p.id === projectId);
  if (doomed) {
    const doomedNorm = normalizeExtraDirPath(doomed.rootPath);
    if (doomedNorm) {
      const dismissed = readDismissedProjectRoots();
      dismissed.add(doomedNorm);
      writeDismissedProjectRoots(dismissed);
    }
    if (isFavoriteWorkspaceRoot(doomed.rootPath)) {
      toggleFavoriteWorkspaceRoot(doomed.rootPath);
    }
    const storage = getSafeStorage();
    if (storage) {
      try {
        const activeRoot = storage.getItem(WORKSPACE_ROOT_STORAGE_KEY) ?? '';
        const activeNorm = activeRoot ? normalizeExtraDirPath(activeRoot) : '';
        const activeWt = extractProjectWorktreeInfo(activeRoot);
        if (activeNorm === doomedNorm || activeWt?.projectRoot === doomedNorm) {
          clearActiveWorkspaceToPureChat();
        }
      } catch {
        // ignore storage errors
      }
    }
  }
  return writeAll(current.filter((p) => p.id !== projectId));
}

export function touchProjectActivity(projectId: string): void {
  const current = readManagedProjects();
  const now = Date.now();
  const next = current.map((p) =>
    p.id === projectId ? { ...p, lastActiveAt: now, updatedAt: now } : p,
  );
  writeAll(next);
}

export function addProjectTask(projectId: string, title: string): ManagedProject[] {
  const clean = title.trim();
  if (!clean) return readManagedProjects();
  const now = Date.now();
  const task: ProjectTaskItem = {
    id: `tsk_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: clean.slice(0, 120),
    done: false,
    createdAt: now,
  };
  const next = writeAll(
    readManagedProjects().map((p) =>
      p.id === projectId
        ? { ...p, tasks: [task, ...p.tasks], updatedAt: now, lastActiveAt: now }
        : p,
    ),
  );
  const target = next.find((p) => p.id === projectId);
  if (target) syncProjectManifestToDisk(target);
  return next;
}

export function toggleProjectTask(projectId: string, taskId: string): ManagedProject[] {
  const now = Date.now();
  const next = writeAll(
    readManagedProjects().map((p) =>
      p.id === projectId
        ? {
            ...p,
            tasks: p.tasks.map((t) => (t.id === taskId ? { ...t, done: !t.done } : t)),
            updatedAt: now,
            lastActiveAt: now,
          }
        : p,
    ),
  );
  const target = next.find((p) => p.id === projectId);
  if (target) syncProjectManifestToDisk(target);
  return next;
}

export function deleteProjectTask(projectId: string, taskId: string): ManagedProject[] {
  const now = Date.now();
  const next = writeAll(
    readManagedProjects().map((p) =>
      p.id === projectId
        ? {
            ...p,
            tasks: p.tasks.filter((t) => t.id !== taskId),
            updatedAt: now,
          }
        : p,
    ),
  );
  const target = next.find((p) => p.id === projectId);
  if (target) syncProjectManifestToDisk(target);
  return next;
}

export function setActiveProjectRoot(rootPath: string): void {
  const clean = rootPath.trim();
  if (!clean || clean === '.') return;
  trustWorkspace(clean);
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(WORKSPACE_ROOT_STORAGE_KEY, clean);
    } catch {
      // ignore storage errors
    }
  }
  setExplicitPureChatMode(false);
  if (!isFavoriteWorkspaceRoot(clean)) {
    toggleFavoriteWorkspaceRoot(clean);
  }
  const project = findProjectByRootPath(clean);
  if (project) {
    touchProjectActivity(project.id);
  }
}

export const PROJECT_KIND_DEFAULT_APPS: Record<ProjectKind, string[]> = {
  code: ['full-stack-dev', 'qa-testing'],
  product: ['product-manager', 'project-manager'],
  content: ['short-video', 'doc-studio'],
  business: ['sales-growth', 'project-manager'],
  data: ['excel-studio', 'finance-analyst'],
};
