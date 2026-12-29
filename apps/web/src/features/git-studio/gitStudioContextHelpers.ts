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

function isWideCodePoint(codePoint: number): boolean {
  if (codePoint < 0x1100) return false;
  return (
    codePoint <= 0x115f ||
    (codePoint >= 0x2e80 && codePoint <= 0xa4cf) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe10 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff00 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    codePoint >= 0x20000
  );
}

/**
 * Estimates visual monospace column width for a line, expanding tabs and
 * treating East Asian wide / CJK / fullwidth code points as 2 columns.
 */
export function computeVisualLineColumns(line: string, tabSize = 4): number {
  if (!line) return 0;
  let cols = 0;
  const safeTab = Math.max(1, tabSize);
  for (let i = 0; i < line.length; ) {
    const cp = line.codePointAt(i);
    if (cp === undefined) break;
    if (cp === 0x09) {
      cols += safeTab - (cols % safeTab);
    } else if (isWideCodePoint(cp)) {
      cols += 2;
    } else {
      cols += 1;
    }
    i += cp > 0xffff ? 2 : 1;
  }
  return cols;
}

export interface CodeContentMinWidthOptions {
  charWidthPx: number;
  gutterWidthPx: number;
  paddingPx?: number;
  maxWidthPx?: number;
  tabSize?: number;
}

/**
 * Computes a bounded minimum pixel width for virtualized code/diff containers
 * so horizontal scrollbars accurately cover the longest line even when off-screen.
 */
export function computeCodeContentMinWidthPx(
  lines: Iterable<string>,
  options: CodeContentMinWidthOptions,
): number {
  const paddingPx = options.paddingPx ?? 48;
  const maxWidthPx = options.maxWidthPx ?? 24000;
  const tabSize = options.tabSize ?? 4;
  let maxCols = 0;
  for (const line of lines) {
    if (!line) continue;
    const cols = computeVisualLineColumns(line, tabSize);
    if (cols > maxCols) maxCols = cols;
  }
  const minBase = Math.ceil(options.gutterWidthPx + paddingPx);
  const raw = Math.ceil(maxCols * options.charWidthPx + options.gutterWidthPx + paddingPx);
  return Math.max(minBase, Math.min(maxWidthPx, raw));
}
