import { translate } from '../../i18n';

export type DiffLineKind = 'context' | 'add' | 'del' | 'meta';

export interface ParsedDiffLine {
  kind: DiffLineKind;
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface ParsedDiffHunk {
  header: string;
  oldStart: number;
  newStart: number;
  lines: ParsedDiffLine[];
}

export type DiffFileStatus = 'modified' | 'added' | 'deleted' | 'renamed';

export interface ParsedDiffFile {
  filePath: string;
  oldPath?: string;
  status: DiffFileStatus;
  additions: number;
  deletions: number;
  isBinary: boolean;
  hunks: ParsedDiffHunk[];
}

export interface DiffReviewComment {
  id: string;
  workspaceRoot: string;
  filePath: string;
  scope: 'unstaged' | 'staged';
  lineNumber: number;
  startLine?: number;
  side: 'modified' | 'original';
  codeExcerpt?: string;
  body: string;
  createdAt: number;
  updatedAt?: number;
  sentAt?: number;
}

const COMMENTS_STORAGE_KEY = 'mateone.diffReview.comments.v1';
const REVIEWED_STORAGE_KEY = 'mateone.diffReview.reviewed.v1';

function stripGitPrefix(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('a/') || trimmed.startsWith('b/')) {
    return trimmed.slice(2);
  }
  return trimmed;
}

/** Parse standard `git diff` unified patch text into structured files, hunks, and numbered lines. */
export function parseUnifiedGitDiff(diffText: string): ParsedDiffFile[] {
  if (!diffText || !diffText.trim()) return [];

  const rawLines = diffText.replace(/\r?\n$/, '').split(/\r?\n/);
  const files: ParsedDiffFile[] = [];
  let curFile: ParsedDiffFile | null = null;
  let curHunk: ParsedDiffHunk | null = null;
  let oldCursor = 0;
  let newCursor = 0;
  let oldRemaining: number | null = null;
  let newRemaining: number | null = null;

  const flushHunk = () => {
    if (curFile && curHunk) {
      curFile.hunks.push(curHunk);
      curHunk = null;
    }
  };

  const flushFile = () => {
    flushHunk();
    if (curFile) {
      files.push(curFile);
      curFile = null;
    }
  };

  for (const line of rawLines) {
    if (line.startsWith('diff --git ')) {
      flushFile();
      const match = /^diff --git\s+a\/(.+?)\s+b\/(.+)$/.exec(line);
      const oldPath = match ? match[1] : undefined;
      const newPath = match ? match[2] : line.slice('diff --git '.length).trim();
      curFile = {
        filePath: newPath,
        oldPath: oldPath && oldPath !== newPath ? oldPath : undefined,
        status: 'modified',
        additions: 0,
        deletions: 0,
        isBinary: false,
        hunks: [],
      };
      continue;
    }

    if (!curFile) {
      // Handle headerless unified diff chunks gracefully
      if (line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('@@ ')) {
        curFile = {
          filePath: 'changes.patch',
          status: 'modified',
          additions: 0,
          deletions: 0,
          isBinary: false,
          hunks: [],
        };
      } else {
        continue;
      }
    }

    if (!curHunk) {
      if (line.startsWith('new file mode ')) {
        curFile.status = 'added';
        continue;
      }
      if (line.startsWith('deleted file mode ')) {
        curFile.status = 'deleted';
        continue;
      }
      if (line.startsWith('rename from ')) {
        curFile.status = 'renamed';
        curFile.oldPath = line.slice('rename from '.length).trim();
        continue;
      }
      if (line.startsWith('rename to ')) {
        curFile.status = 'renamed';
        curFile.filePath = line.slice('rename to '.length).trim();
        continue;
      }
      if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
        curFile.isBinary = true;
        continue;
      }
      if (line.startsWith('--- ')) {
        const src = line.slice(4).trim();
        if (src === '/dev/null') {
          curFile.status = 'added';
        } else {
          const clean = stripGitPrefix(src);
          if (clean && clean !== curFile.filePath) {
            curFile.oldPath = clean;
          }
        }
        continue;
      }
      if (line.startsWith('+++ ')) {
        const dst = line.slice(4).trim();
        if (dst === '/dev/null') {
          curFile.status = 'deleted';
        } else {
          curFile.filePath = stripGitPrefix(dst);
        }
        continue;
      }
      if (
        line.startsWith('index ') ||
        line.startsWith('old mode ') ||
        line.startsWith('new mode ') ||
        line.startsWith('similarity index ') ||
        line.startsWith('dissimilarity index ')
      ) {
        continue;
      }
    }

    if (line.startsWith('@@ ')) {
      flushHunk();
      const hunkMatch = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(.*)$/.exec(line);
      oldCursor = hunkMatch ? Number(hunkMatch[1]) : 1;
      newCursor = hunkMatch ? Number(hunkMatch[3]) : 1;
      oldRemaining = hunkMatch ? (hunkMatch[2] !== undefined ? Number(hunkMatch[2]) : 1) : null;
      newRemaining = hunkMatch ? (hunkMatch[4] !== undefined ? Number(hunkMatch[4]) : 1) : null;
      curHunk = {
        header: line,
        oldStart: oldCursor,
        newStart: newCursor,
        lines: [],
      };
      continue;
    }

    if (!curHunk) continue;

    if (line.startsWith('+')) {
      curFile.additions += 1;
      curHunk.lines.push({
        kind: 'add',
        oldLine: null,
        newLine: newCursor,
        text: line.slice(1),
      });
      newCursor += 1;
      if (newRemaining !== null && newRemaining > 0) newRemaining -= 1;
    } else if (line.startsWith('-')) {
      curFile.deletions += 1;
      curHunk.lines.push({
        kind: 'del',
        oldLine: oldCursor,
        newLine: null,
        text: line.slice(1),
      });
      oldCursor += 1;
      if (oldRemaining !== null && oldRemaining > 0) oldRemaining -= 1;
    } else if (line.startsWith('\\')) {
      curHunk.lines.push({
        kind: 'meta',
        oldLine: null,
        newLine: null,
        text: line,
      });
    } else {
      if (line === '' && oldRemaining === 0 && newRemaining === 0) {
        continue;
      }
      const content = line.startsWith(' ') ? line.slice(1) : line;
      curHunk.lines.push({
        kind: 'context',
        oldLine: oldCursor,
        newLine: newCursor,
        text: content,
      });
      oldCursor += 1;
      newCursor += 1;
      if (oldRemaining !== null && oldRemaining > 0) oldRemaining -= 1;
      if (newRemaining !== null && newRemaining > 0) newRemaining -= 1;
    }
  }

  flushFile();
  return files;
}

function escapeCommentBody(body: string): string {
  return body
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

export function formatSingleDiffComment(comment: DiffReviewComment): string {
  const escaped = escapeCommentBody(comment.body.trim());
  const locationLabel =
    comment.lineNumber === 0
      ? 'Scope: file'
      : comment.startLine !== undefined && comment.startLine !== comment.lineNumber
        ? `Lines: ${Math.min(comment.startLine, comment.lineNumber)}-${Math.max(comment.startLine, comment.lineNumber)}`
        : `Line: ${comment.lineNumber}`;

  const lines = [`File: ${comment.filePath}`, locationLabel];
  if (comment.side === 'original' && comment.lineNumber > 0) {
    lines.push('Side: original');
  }
  const excerpt = comment.codeExcerpt?.trim();
  if (excerpt) {
    const quoted = excerpt
      .split(/\r?\n/)
      .slice(0, 4)
      .map((l) => `> ${l}`)
      .join('\n');
    lines.push(`Code:\n${quoted}`);
  }
  lines.push(`User comment: "${escaped}"`);
  return lines.join('\n');
}

export function formatDiffReviewFeedback(
  comments: readonly DiffReviewComment[],
  localeOrIsZh: string | boolean,
): string {
  if (comments.length === 0) return '';
  const effLocale =
    typeof localeOrIsZh === 'string' ? localeOrIsZh : localeOrIsZh ? 'zh-CN' : 'en';
  const header = translate(effLocale, 'ws.diff.feedbackHeader', { count: comments.length });
  const blocks = comments.map(formatSingleDiffComment).join('\n\n');
  return `${header}\n\n${blocks}`;
}

export function formatCommitDraftPrompt(
  files: readonly ParsedDiffFile[],
  branch: string,
  localeOrIsZh: string | boolean,
): string {
  const effLocale =
    typeof localeOrIsZh === 'string' ? localeOrIsZh : localeOrIsZh ? 'zh-CN' : 'en';
  const totalAdd = files.reduce((s, f) => s + f.additions, 0);
  const totalDel = files.reduce((s, f) => s + f.deletions, 0);
  const summaryLines = files
    .slice(0, 20)
    .map((f) => `- [${f.status}] ${f.filePath} (+${f.additions} / -${f.deletions})`)
    .join('\n');
  const suffix = files.length > 20 ? `\n... +${files.length - 20} more files` : '';
  return translate(effLocale, 'ws.diff.commitDraftPrompt', {
    branch,
    fileCount: files.length,
    add: totalAdd,
    del: totalDel,
    summaryLines: `${summaryLines}${suffix}`,
  });
}

function normalizeWorkspaceKey(workspaceRoot: string): string {
  return workspaceRoot.trim().replace(/\/+$/, '') || '.';
}

export function readDiffComments(workspaceRoot: string): DiffReviewComment[] {
  try {
    const raw = localStorage.getItem(COMMENTS_STORAGE_KEY);
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, DiffReviewComment[]>;
    const key = normalizeWorkspaceKey(workspaceRoot);
    return Array.isArray(map?.[key]) ? map[key] : [];
  } catch {
    return [];
  }
}

export function writeDiffComments(
  workspaceRoot: string,
  comments: DiffReviewComment[],
): void {
  try {
    const raw = localStorage.getItem(COMMENTS_STORAGE_KEY);
    const map =
      raw && typeof JSON.parse(raw) === 'object'
        ? (JSON.parse(raw) as Record<string, DiffReviewComment[]>)
        : {};
    const key = normalizeWorkspaceKey(workspaceRoot);
    if (comments.length === 0) {
      delete map[key];
    } else {
      map[key] = comments;
    }
    localStorage.setItem(COMMENTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function readReviewedFiles(workspaceRoot: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(REVIEWED_STORAGE_KEY);
    if (!raw) return {};
    const map = JSON.parse(raw) as Record<string, Record<string, boolean>>;
    const key = normalizeWorkspaceKey(workspaceRoot);
    const entry = map?.[key];
    return entry && typeof entry === 'object' ? entry : {};
  } catch {
    return {};
  }
}

export function writeReviewedFiles(
  workspaceRoot: string,
  reviewed: Record<string, boolean>,
): void {
  try {
    const raw = localStorage.getItem(REVIEWED_STORAGE_KEY);
    const map =
      raw && typeof JSON.parse(raw) === 'object'
        ? (JSON.parse(raw) as Record<string, Record<string, boolean>>)
        : {};
    const key = normalizeWorkspaceKey(workspaceRoot);
    const hasAny = Object.values(reviewed).some(Boolean);
    if (!hasAny) {
      delete map[key];
    } else {
      map[key] = reviewed;
    }
    localStorage.setItem(REVIEWED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}
