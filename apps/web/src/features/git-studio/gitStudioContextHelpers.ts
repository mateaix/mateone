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

export type CodeSelectionAiAction = 'explain' | 'review' | 'optimize' | 'tests' | 'custom';

/**
 * Returns a Markdown backtick fence longer than any consecutive backtick run in
 * the snippet so nested code blocks never break the generated prompt.
 */
export function computeSafeCodeFence(snippet: string): string {
  let maxRun = 0;
  let current = 0;
  for (let i = 0; i < snippet.length; i += 1) {
    if (snippet[i] === '`') {
      current += 1;
      if (current > maxRun) maxRun = current;
    } else {
      current = 0;
    }
  }
  return '`'.repeat(Math.max(3, maxRun + 1));
}

/**
 * Extracts a clean single-line text query suitable for global code search.
 */
export function extractSingleLineSearchQuery(selectedText: string): string | null {
  if (!selectedText || /[\r\n]/.test(selectedText)) return null;
  const trimmed = selectedText.trim();
  if (!trimmed || trimmed.length > 80) return null;
  return trimmed;
}

export interface SelectionPopoverGeometryParams {
  selTop: number;
  selBottom: number;
  selCenterX: number;
  paneWidth: number;
  paneHeight: number;
  popoverWidth: number;
  popoverHeight: number;
  headerSafeTop?: number;
}

/**
 * Positions a floating selection popover above the highlighted code range,
 * flipping below if near the pane header and clamping inside pane bounds.
 */
export function clampSelectionPopoverPosition(
  params: SelectionPopoverGeometryParams,
): { left: number; top: number; placement: 'above' | 'below' } {
  const {
    selTop,
    selBottom,
    selCenterX,
    paneWidth,
    paneHeight,
    popoverWidth,
    popoverHeight,
    headerSafeTop = 52,
  } = params;
  const gap = 10;
  const margin = 12;
  const maxLeft = Math.max(margin, paneWidth - popoverWidth - margin);
  const left = Math.max(margin, Math.min(maxLeft, Math.round(selCenterX - popoverWidth / 2)));

  const maxTop = Math.max(margin, paneHeight - popoverHeight - margin);
  const aboveTop = selTop - popoverHeight - gap;
  if (aboveTop >= headerSafeTop) {
    return {
      left,
      top: Math.max(margin, Math.min(maxTop, Math.round(aboveTop))),
      placement: 'above',
    };
  }
  const belowTop = selBottom + gap;
  return {
    left,
    top: Math.max(margin, Math.min(maxTop, Math.round(belowTop))),
    placement: 'below',
  };
}

export interface CodeSelectionPromptParams {
  relPath: string;
  absPath?: string;
  startLine?: number | null;
  endLine?: number | null;
  snippet: string;
  language?: string;
  action?: CodeSelectionAiAction;
  customQuestion?: string;
  locale?: 'zh' | 'en';
  maxChars?: number;
}

/**
 * Builds a structured chat prompt with relative path, optional absolute path,
 * line range, and safely fenced code snippet for AI analysis.
 */
export function buildCodeSelectionChatPrompt(params: CodeSelectionPromptParams): string {
  const {
    relPath,
    absPath,
    startLine,
    endLine,
    snippet,
    language = '',
    action = 'explain',
    customQuestion,
    locale = 'zh',
    maxChars = 12000,
  } = params;

  const isZh = locale === 'zh';
  const loc = formatPathWithLine(relPath, startLine, endLine);
  const hasDistinctAbs = Boolean(absPath && absPath.trim() && absPath.trim() !== relPath.trim());
  const absSuffix = hasDistinctAbs
    ? isZh
      ? `\n完整路径：\`${absPath!.trim()}\``
      : `\nFull path: \`${absPath!.trim()}\``
    : '';

  let body = snippet;
  if (body.length > maxChars) {
    body = `${body.slice(0, maxChars)}\n// ... (truncated)`;
  }
  const fence = computeSafeCodeFence(body);
  const langTag = language.trim();

  const question = customQuestion?.trim() ?? '';
  const effectiveAction: CodeSelectionAiAction =
    action === 'custom' && !question ? 'explain' : action;

  let header: string;
  if (isZh) {
    switch (effectiveAction) {
      case 'review':
        header = `请帮我审查 \`${loc}\` 的这段代码，重点排查潜在 Bug、边界条件与安全风险：`;
        break;
      case 'optimize':
        header = `请帮我优化 \`${loc}\` 的这段代码，给出可读性、性能或结构改进建议：`;
        break;
      case 'tests':
        header = `请为 \`${loc}\` 的这段代码编写有针对性的单元测试用例：`;
        break;
      case 'custom':
        header = `${question}\n\n参考代码：\`${loc}\``;
        break;
      default:
        header = `请帮我分析 \`${loc}\` 的这段代码（职责、关键逻辑与上下文影响）：`;
        break;
    }
  } else {
    switch (effectiveAction) {
      case 'review':
        header = `Please review this code from \`${loc}\` for potential bugs, edge cases, and security risks:`;
        break;
      case 'optimize':
        header = `Please suggest readability, performance, or structural improvements for this code from \`${loc}\`:`;
        break;
      case 'tests':
        header = `Please write focused unit tests for this code from \`${loc}\`:`;
        break;
      case 'custom':
        header = `${question}\n\nReference code: \`${loc}\``;
        break;
      default:
        header = `Please explain this code from \`${loc}\` (purpose, key logic, and context impact):`;
        break;
    }
  }

  return `${header}${absSuffix}\n\n${fence}${langTag}\n${body}\n${fence}`;
}
