export type TabCloseMode = 'close' | 'others' | 'left' | 'right' | 'all';

export function applyTabCloseAction<T extends { path: string }>(
  tabs: T[],
  activePath: string | null,
  targetPath: string,
  mode: TabCloseMode,
): { tabs: T[]; activePath: string | null } {
  if (mode === 'all') {
    return { tabs: [], activePath: null };
  }

  const idx = tabs.findIndex((tb) => tb.path === targetPath);
  if (idx < 0) {
    return { tabs, activePath };
  }

  if (mode === 'close') {
    const next = tabs.filter((tb) => tb.path !== targetPath);
    if (activePath === targetPath) {
      const fallback = next[Math.min(idx, next.length - 1)]?.path ?? null;
      return { tabs: next, activePath: fallback };
    }
    return { tabs: next, activePath };
  }

  if (mode === 'others') {
    return { tabs: [tabs[idx]], activePath: targetPath };
  }

  if (mode === 'left') {
    const next = tabs.slice(idx);
    const keepActive = activePath !== null && next.some((tb) => tb.path === activePath);
    return { tabs: next, activePath: keepActive ? activePath : targetPath };
  }

  // mode === 'right'
  const next = tabs.slice(0, idx + 1);
  const keepActive = activePath !== null && next.some((tb) => tb.path === activePath);
  return { tabs: next, activePath: keepActive ? activePath : targetPath };
}

export function joinWorkspacePath(rootPath: string, relPath: string): string {
  const cleanRoot = rootPath.trim().replace(/[\\/]+$/, '');
  const cleanRel = relPath.trim().replace(/^[\\/]+/, '');
  if (!cleanRoot) return cleanRel;
  if (!cleanRel) return cleanRoot;
  const useBackslash = /^[A-Za-z]:\\/.test(cleanRoot) || (cleanRoot.includes('\\') && !cleanRoot.includes('/'));
  const sep = useBackslash ? '\\' : '/';
  const normalizedRel = useBackslash ? cleanRel.replace(/\//g, '\\') : cleanRel.replace(/\\/g, '/');
  return `${cleanRoot}${sep}${normalizedRel}`;
}

export function extractPathBasename(relPath: string): string {
  const trimmed = relPath.trim().replace(/[\\/]+$/, '');
  if (!trimmed) return '';
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

export function formatPathWithLine(
  path: string,
  startLine?: number | null,
  endLine?: number | null,
): string {
  if (!path) return '';
  if (!startLine || startLine <= 0) return path;
  if (endLine && endLine > startLine) {
    return `${path}:${startLine}-${endLine}`;
  }
  return `${path}:${startLine}`;
}

export function appendGitignoreEntry(
  existingContent: string,
  relPath: string,
): { content: string; added: boolean; entry: string } {
  const entry = relPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  if (!entry) {
    return { content: existingContent, added: false, entry: '' };
  }

  const lines = existingContent ? existingContent.split(/\r?\n/) : [];
  const exists = lines.some((line) => {
    const trimmed = line.trim();
    return trimmed === entry || trimmed === `/${entry}`;
  });
  if (exists) {
    return { content: existingContent, added: false, entry };
  }

  const eol = existingContent.includes('\r\n') ? '\r\n' : '\n';
  if (!existingContent) {
    return { content: `${entry}${eol}`, added: true, entry };
  }
  const needsLeadingEol = !existingContent.endsWith('\n') && !existingContent.endsWith('\r');
  return {
    content: `${existingContent}${needsLeadingEol ? eol : ''}${entry}${eol}`,
    added: true,
    entry,
  };
}

export const MAX_HYDRATED_CODE_TABS = 8;

export function evictInactiveTabPayloads<
  T extends {
    path: string;
    data: unknown | null;
    blame: unknown | null;
    dirty: boolean;
    isVirtual?: boolean;
    lastAccessedAt?: number;
  },
>(tabs: T[], activePath: string | null, maxHydrated = MAX_HYDRATED_CODE_TABS): T[] {
  const hydratedCandidates = tabs
    .filter(
      (tb) =>
        tb.path !== activePath &&
        !tb.dirty &&
        !tb.isVirtual &&
        (tb.data !== null || tb.blame !== null),
    )
    .sort((a, b) => (b.lastAccessedAt ?? 0) - (a.lastAccessedAt ?? 0));

  const keepOtherBudget = Math.max(0, maxHydrated - 1);
  if (hydratedCandidates.length <= keepOtherBudget) {
    return tabs;
  }

  const evictPaths = new Set(hydratedCandidates.slice(keepOtherBudget).map((tb) => tb.path));
  return tabs.map((tb) =>
    evictPaths.has(tb.path) ? { ...tb, data: null, blame: null } : tb,
  );
}

import type { GitStatusResponse, StatusFileEntry } from './gitStudioApi';

function encodeStatusGroup(entries: StatusFileEntry[]): string {
  return entries
    .map((e) => `${e.path}:${e.kind}:${e.indexStatus}${e.worktreeStatus}`)
    .sort()
    .join(',');
}

export function computeGitStatusSignature(status: GitStatusResponse | null): string {
  if (!status) return '';
  return [
    status.repoRoot ?? status.rootPath,
    status.isGitRepo ? '1' : '0',
    status.branch ?? '',
    status.headOid ?? '',
    status.detached ? '1' : '0',
    status.ahead,
    status.behind,
    status.inProgressOp ?? '',
    status.totalChanges,
    encodeStatusGroup(status.conflicted),
    encodeStatusGroup(status.staged),
    encodeStatusGroup(status.unstaged),
    encodeStatusGroup(status.untracked),
  ].join('|');
}
