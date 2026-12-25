import type { TurnChangeSetItem } from '../../lib/engineeringApi';
import type { ParsedDiffLine } from './diffReviewModel';

export interface MarkdownDiffDisplayLine {
  kind: 'add' | 'del' | 'hunk' | 'meta' | 'context';
  lineNum: number | null;
  text: string;
}

export function parseMarkdownDiffLines(raw: string): {
  lines: MarkdownDiffDisplayLine[];
  additions: number;
  deletions: number;
} {
  const normalized = (raw ?? '').replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
  if (!normalized) {
    return { lines: [], additions: 0, deletions: 0 };
  }

  const rawLines = normalized.split('\n');
  const hasHunkHeader = rawLines.some((l) => l.startsWith('@@'));
  let inHunk = false;
  let oldCursor = 1;
  let newCursor = 1;
  let additions = 0;
  let deletions = 0;
  const lines: MarkdownDiffDisplayLine[] = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i] ?? '';

    if (line.startsWith('@@')) {
      const m = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(line);
      if (m) {
        oldCursor = Number(m[1]);
        newCursor = Number(m[2]);
      }
      inHunk = true;
      lines.push({ kind: 'hunk', lineNum: null, text: line });
      continue;
    }

    if (
      line.startsWith('+++') ||
      line.startsWith('---') ||
      line.startsWith('diff --git ') ||
      line.startsWith('index ') ||
      line.startsWith('new file mode ') ||
      line.startsWith('deleted file mode ') ||
      line.startsWith('\\')
    ) {
      lines.push({ kind: 'meta', lineNum: null, text: line });
      continue;
    }

    if (line.startsWith('+')) {
      additions += 1;
      const lineNum = hasHunkHeader ? newCursor : i + 1;
      newCursor += 1;
      lines.push({ kind: 'add', lineNum, text: line.slice(1) });
      continue;
    }

    if (line.startsWith('-')) {
      deletions += 1;
      const lineNum = hasHunkHeader ? oldCursor : i + 1;
      oldCursor += 1;
      lines.push({ kind: 'del', lineNum, text: line.slice(1) });
      continue;
    }

    const lineNum = hasHunkHeader ? newCursor : i + 1;
    if (inHunk) {
      oldCursor += 1;
      newCursor += 1;
    }
    const text = inHunk && line.startsWith(' ') ? line.slice(1) : line;
    lines.push({ kind: 'context', lineNum, text });
  }

  return { lines, additions, deletions };
}

export interface SplitDiffRow {
  left: ParsedDiffLine | null;
  right: ParsedDiffLine | null;
  leftIndex: number | null;
  rightIndex: number | null;
}

export function buildSplitDiffRows(lines: readonly ParsedDiffLine[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = [];
  let i = 0;

  while (i < lines.length) {
    const cur = lines[i];

    if (cur.kind === 'context') {
      rows.push({ left: cur, right: cur, leftIndex: i, rightIndex: i });
      i += 1;
      continue;
    }

    if (cur.kind === 'meta') {
      rows.push({ left: cur, right: null, leftIndex: i, rightIndex: null });
      i += 1;
      continue;
    }

    if (cur.kind === 'del') {
      const dels: Array<{ line: ParsedDiffLine; index: number }> = [];
      while (i < lines.length && lines[i].kind === 'del') {
        dels.push({ line: lines[i], index: i });
        i += 1;
      }
      const adds: Array<{ line: ParsedDiffLine; index: number }> = [];
      while (i < lines.length && lines[i].kind === 'add') {
        adds.push({ line: lines[i], index: i });
        i += 1;
      }
      const count = Math.max(dels.length, adds.length);
      for (let k = 0; k < count; k += 1) {
        rows.push({
          left: dels[k]?.line ?? null,
          right: adds[k]?.line ?? null,
          leftIndex: dels[k]?.index ?? null,
          rightIndex: adds[k]?.index ?? null,
        });
      }
      continue;
    }

    // Standalone add line
    rows.push({ left: null, right: cur, leftIndex: null, rightIndex: i });
    i += 1;
  }

  return rows;
}

/**
 * Converts a persisted TurnChangeSetItem into standard unified diff text so
 * InteractiveDiffReviewer can display turn snapshots identically to live git diff.
 */
export function turnChangeSetToUnifiedDiff(changeSet: TurnChangeSetItem): string {
  const out: string[] = [];
  for (const file of changeSet.files) {
    const cleanPath = file.path.replace(/^\/+/, '');
    out.push(`diff --git a/${cleanPath} b/${cleanPath}`);
    if (file.kind === 'created') {
      out.push('new file mode 100644');
      out.push('--- /dev/null');
      out.push(`+++ b/${cleanPath}`);
    } else if (file.kind === 'deleted') {
      out.push('deleted file mode 100644');
      out.push(`--- a/${cleanPath}`);
      out.push('+++ /dev/null');
    } else {
      out.push(`--- a/${cleanPath}`);
      out.push(`+++ b/${cleanPath}`);
    }
    for (const hunk of file.hunks) {
      out.push(`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`);
      for (const ln of hunk.lines) {
        const prefix = ln.kind === 'added' ? '+' : ln.kind === 'removed' ? '-' : ' ';
        out.push(`${prefix}${ln.content}`);
      }
    }
  }
  return out.join('\n');
}
