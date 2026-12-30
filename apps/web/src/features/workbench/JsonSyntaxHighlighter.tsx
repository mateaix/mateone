import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Search,
  X,
} from 'lucide-react';

export type JsonTokenKind =
  | 'key'
  | 'string'
  | 'number'
  | 'boolean'
  | 'null'
  | 'punctuation'
  | 'plain';

export interface JsonToken {
  kind: JsonTokenKind;
  text: string;
}

const TOKEN_CLASS: Record<JsonTokenKind, string> = {
  key: 'font-medium text-sky-700 dark:text-sky-300',
  string: 'text-emerald-700 dark:text-emerald-300',
  number: 'text-amber-700 dark:text-amber-300',
  boolean: 'font-medium text-violet-700 dark:text-violet-300',
  null: 'italic text-rose-600 dark:text-rose-400',
  punctuation: 'text-slate-500 dark:text-slate-400',
  plain: '',
};

/**
 * Single-pass linear tokenizer for pretty-printed or single-line JSON.
 * Handles escaped quotes, colons inside string values, negative/scientific numbers,
 * booleans, null, and structural punctuation without regex backtracking.
 */
export function tokenizeJsonLine(line: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  const n = line.length;
  let i = 0;

  while (i < n) {
    const ch = line[i];

    // Whitespace run
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      let j = i + 1;
      while (j < n && (line[j] === ' ' || line[j] === '\t' || line[j] === '\r')) j += 1;
      tokens.push({ kind: 'plain', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // String (distinguish object key when followed by optional whitespace + ':')
    if (ch === '"') {
      let j = i + 1;
      let escaped = false;
      while (j < n) {
        const c = line[j];
        if (escaped) {
          escaped = false;
        } else if (c === '\\') {
          escaped = true;
        } else if (c === '"') {
          j += 1;
          break;
        }
        j += 1;
      }
      let k = j;
      while (k < n && (line[k] === ' ' || line[k] === '\t')) k += 1;
      const isKey = k < n && line[k] === ':';
      tokens.push({ kind: isKey ? 'key' : 'string', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Structural punctuation
    if (ch === '{' || ch === '}' || ch === '[' || ch === ']' || ch === ':' || ch === ',') {
      tokens.push({ kind: 'punctuation', text: ch });
      i += 1;
      continue;
    }

    // Number (int, float, negative, exponent)
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      let j = i + 1;
      while (j < n && /[0-9.eE+-]/.test(line[j])) j += 1;
      const seg = line.slice(i, j);
      if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(seg)) {
        tokens.push({ kind: 'number', text: seg });
      } else {
        tokens.push({ kind: 'plain', text: seg });
      }
      i = j;
      continue;
    }

    // Keywords: true / false / null
    if (line.startsWith('true', i) && !/[a-zA-Z0-9_]/.test(line[i + 4] ?? '')) {
      tokens.push({ kind: 'boolean', text: 'true' });
      i += 4;
      continue;
    }
    if (line.startsWith('false', i) && !/[a-zA-Z0-9_]/.test(line[i + 5] ?? '')) {
      tokens.push({ kind: 'boolean', text: 'false' });
      i += 5;
      continue;
    }
    if (line.startsWith('null', i) && !/[a-zA-Z0-9_]/.test(line[i + 4] ?? '')) {
      tokens.push({ kind: 'null', text: 'null' });
      i += 4;
      continue;
    }

    // Fallback plain character
    let j = i + 1;
    while (j < n && !' \t\r"{}[]:,-0123456789tfn'.includes(line[j])) {
      j += 1;
    }
    tokens.push({ kind: 'plain', text: line.slice(i, j) });
    i = j;
  }

  return tokens;
}

/**
 * Single-pass O(N) fold-range detector for pretty-printed JSON lines.
 * Returns a map from opening line index -> matching closing line index.
 */
export function computeJsonFoldRanges(rawLines: string[]): Map<number, number> {
  const ranges = new Map<number, number>();
  const stack: Array<{ line: number; openChar: '{' | '[' }> = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) continue;

    // Closing bracket/brace at start of line
    if (trimmed[0] === '}' || trimmed[0] === ']') {
      const closeChar = trimmed[0];
      const expectedOpen = closeChar === '}' ? '{' : '[';
      for (let s = stack.length - 1; s >= 0; s -= 1) {
        if (stack[s].openChar === expectedOpen) {
          const entry = stack.splice(s, 1)[0];
          if (i > entry.line) {
            ranges.set(entry.line, i);
          }
          break;
        }
      }
    }

    // Opening bracket/brace at end of line (ignore single-line empty `{}` / `[]`)
    const last = trimmed[trimmed.length - 1];
    if (
      (last === '{' || last === '[') &&
      !trimmed.endsWith('{}') &&
      !trimmed.endsWith('[]')
    ) {
      stack.push({ line: i, openChar: last });
    }
  }

  return ranges;
}

function renderHighlightedText(
  text: string,
  needleLower: string,
  activeLineMatch: boolean,
  keyPrefix: string,
) {
  if (!needleLower) return text;
  const hay = text.toLowerCase();
  const nLen = needleLower.length;
  const parts: Array<string | ReactNode> = [];
  let cursor = 0;
  let pos = hay.indexOf(needleLower, cursor);
  let hit = 0;
  while (pos !== -1) {
    if (pos > cursor) {
      parts.push(text.slice(cursor, pos));
    }
    parts.push(
      <mark
        key={`${keyPrefix}-m-${hit}`}
        className={`rounded-sm px-px text-inherit ${
          activeLineMatch
            ? 'bg-amber-400/80 ring-1 ring-amber-600/70 dark:bg-amber-400/55 dark:ring-amber-300/80'
            : 'bg-amber-300/55 dark:bg-amber-500/35'
        }`}
      >
        {text.slice(pos, pos + nLen)}
      </mark>,
    );
    cursor = pos + nLen;
    pos = hay.indexOf(needleLower, cursor);
    hit += 1;
  }
  if (parts.length === 0) return text;
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

export interface JsonSyntaxHighlighterProps {
  code: string;
  wrapLines?: boolean;
  maxHighlightBytes?: number;
  onSelectionChange?: (text: string) => void;
  className?: string;
}

export function JsonSyntaxHighlighter({
  code,
  wrapLines = false,
  maxHighlightBytes = 200_000,
  onSelectionChange,
  className = '',
}: JsonSyntaxHighlighterProps) {
  const tooLarge = code.length > maxHighlightBytes;
  const [foldedStarts, setFoldedStarts] = useState<Set<number>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    setFoldedStarts(new Set());
    setActiveMatchIdx(0);
  }, [code]);

  const rawLines = useMemo(() => (tooLarge ? [] : code.split('\n')), [code, tooLarge]);
  const tokenizedLines = useMemo(
    () => (tooLarge ? [] : rawLines.map((raw) => tokenizeJsonLine(raw))),
    [rawLines, tooLarge],
  );
  const foldRanges = useMemo(
    () => (tooLarge ? new Map<number, number>() : computeJsonFoldRanges(rawLines)),
    [rawLines, tooLarge],
  );

  const needleLower = searchQuery.trim().toLowerCase();
  const matchingLineIndices = useMemo(() => {
    if (!needleLower || tooLarge) return [] as number[];
    const hits: number[] = [];
    for (let i = 0; i < rawLines.length; i += 1) {
      if (rawLines[i].toLowerCase().includes(needleLower)) {
        hits.push(i);
      }
    }
    return hits;
  }, [rawLines, needleLower, tooLarge]);

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [needleLower]);

  const activeMatchLine =
    matchingLineIndices.length > 0
      ? matchingLineIndices[activeMatchIdx % matchingLineIndices.length]
      : null;

  // Auto-unfold enclosing ranges & scroll into view when stepping through search matches
  useEffect(() => {
    if (activeMatchLine === null) return;
    setFoldedStarts((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const start of prev) {
        const end = foldRanges.get(start);
        if (end !== undefined && start < activeMatchLine && activeMatchLine <= end) {
          next.delete(start);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    const el = lineRefs.current[activeMatchLine];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeMatchLine, activeMatchIdx, foldRanges]);

  const visibleIndices = useMemo(() => {
    if (tooLarge) return [] as number[];
    const out: number[] = [];
    let i = 0;
    while (i < rawLines.length) {
      out.push(i);
      if (foldedStarts.has(i)) {
        const end = foldRanges.get(i);
        if (end !== undefined && end > i) {
          i = end + 1;
          continue;
        }
      }
      i += 1;
    }
    return out;
  }, [rawLines.length, foldedStarts, foldRanges, tooLarge]);

  const toggleFold = (lineIdx: number) => {
    setFoldedStarts((prev) => {
      const next = new Set(prev);
      if (next.has(lineIdx)) next.delete(lineIdx);
      else next.add(lineIdx);
      return next;
    });
  };

  const foldAll = () => {
    const next = new Set<number>();
    for (const start of foldRanges.keys()) {
      // Keep the outermost root object/array expanded so the summary stays meaningful
      if (start > 0) next.add(start);
    }
    setFoldedStarts(next.size > 0 ? next : new Set(foldRanges.keys()));
  };

  const unfoldAll = () => {
    setFoldedStarts(new Set());
  };

  const stepMatch = (delta: number) => {
    if (matchingLineIndices.length === 0) return;
    setActiveMatchIdx(
      (prev) => (prev + delta + matchingLineIndices.length) % matchingLineIndices.length,
    );
  };

  const handleSelect = () => {
    if (!onSelectionChange) return;
    onSelectionChange(window.getSelection()?.toString() ?? '');
  };

  if (tooLarge) {
    return (
      <div
        data-testid="json-syntax-highlighter"
        className={`relative overflow-auto rounded-lg border font-mono text-[11px] leading-5 ${className}`}
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-canvas)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <div
          className="sticky top-0 flex items-center justify-end border-b px-3 py-1 text-[10px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          超大 JSON · 纯文本渲染
        </div>
        <pre
          onMouseUp={handleSelect}
          onKeyUp={handleSelect}
          className={`p-3 ${wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}`}
        >
          {code}
        </pre>
      </div>
    );
  }

  const gutterWidthCh = Math.max(2, String(rawLines.length).length);

  return (
    <div
      data-testid="json-syntax-highlighter"
      className={`flex flex-col overflow-hidden rounded-lg border font-mono text-[11px] leading-[1.65] ${className}`}
      style={{
        borderColor: 'var(--mo-border-default)',
        backgroundColor: 'var(--mo-bg-canvas)',
        color: 'var(--mo-fg-primary)',
      }}
    >
      {/* Inline search & fold toolbar */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1.5 font-sans text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-surface)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <div
            className="flex h-6 items-center gap-1 rounded-md border px-1.5"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-canvas)',
            }}
          >
            <Search className="h-3 w-3 shrink-0 opacity-50" />
            <input
              data-testid="json-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  stepMatch(e.shiftKey ? -1 : 1);
                } else if (e.key === 'Escape') {
                  setSearchQuery('');
                }
              }}
              placeholder="搜索 JSON..."
              className="w-32 bg-transparent text-[11px] outline-none sm:w-44"
              style={{ color: 'var(--mo-fg-primary)' }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="cursor-pointer opacity-55 hover:opacity-100"
                aria-label="清空搜索"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {needleLower && (
            <>
              <span
                className="font-mono text-[10.5px] tabular-nums"
                style={{ color: matchingLineIndices.length > 0 ? 'var(--mo-fg-secondary)' : '#ef4444' }}
              >
                {matchingLineIndices.length > 0
                  ? `${(activeMatchIdx % matchingLineIndices.length) + 1}/${matchingLineIndices.length}`
                  : '0 匹配'}
              </span>
              <button
                type="button"
                disabled={matchingLineIndices.length === 0}
                onClick={() => stepMatch(-1)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border disabled:opacity-40"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                title="上一个 (Shift+Enter)"
              >
                <ChevronUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={matchingLineIndices.length === 0}
                onClick={() => stepMatch(1)}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border disabled:opacity-40"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                title="下一个 (Enter)"
              >
                <ChevronDown className="h-3 w-3" />
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="json-fold-all"
            disabled={foldRanges.size === 0}
            onClick={foldAll}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-1.5 text-[10.5px] disabled:opacity-40"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            title="全部折叠"
          >
            <ChevronsDownUp className="h-3 w-3" />
            <span>折叠</span>
          </button>
          <button
            type="button"
            data-testid="json-unfold-all"
            disabled={foldedStarts.size === 0}
            onClick={unfoldAll}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-1.5 text-[10.5px] disabled:opacity-40"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            title="全部展开"
          >
            <ChevronsUpDown className="h-3 w-3" />
            <span>展开</span>
          </button>
        </div>
      </div>

      {/* Scrollable highlighted JSON body */}
      <div
        onMouseUp={handleSelect}
        onKeyUp={handleSelect}
        className="min-h-0 flex-1 overflow-auto py-2"
      >
        <div className="min-w-fit">
          {visibleIndices.map((idx) => {
            const tokens = tokenizedLines[idx];
            const foldEnd = foldRanges.get(idx);
            const isFoldable = foldEnd !== undefined;
            const isFolded = foldedStarts.has(idx);
            const isActiveSearchLine = activeMatchLine === idx;
            const closingTrim =
              isFolded && foldEnd !== undefined ? rawLines[foldEnd]?.trim() ?? '' : '';

            return (
              <div
                key={idx}
                ref={(el) => {
                  lineRefs.current[idx] = el;
                }}
                className={`flex items-start px-2 ${
                  isActiveSearchLine
                    ? 'bg-amber-500/10'
                    : 'hover:bg-[var(--mo-bg-hover)]/45'
                }`}
              >
                <span className="mr-1 flex w-4 shrink-0 select-none items-center justify-center pt-0.5">
                  {isFoldable ? (
                    <button
                      type="button"
                      onClick={() => toggleFold(idx)}
                      className="cursor-pointer rounded opacity-55 hover:bg-[var(--mo-bg-hover)] hover:opacity-100"
                      style={{ color: 'var(--mo-fg-muted)' }}
                      aria-label={isFolded ? '展开节点' : '折叠节点'}
                    >
                      {isFolded ? (
                        <ChevronRight className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                  ) : null}
                </span>
                <span
                  aria-hidden="true"
                  className="mr-3 shrink-0 select-none text-right tabular-nums opacity-40"
                  style={{ width: `${gutterWidthCh}ch`, color: 'var(--mo-fg-muted)' }}
                >
                  {idx + 1}
                </span>
                <span
                  className={
                    wrapLines
                      ? 'min-w-0 flex-1 whitespace-pre-wrap break-all'
                      : 'whitespace-pre'
                  }
                >
                  {tokens.length === 0
                    ? ' '
                    : tokens.map((tok, ti) => (
                        <span key={ti} className={TOKEN_CLASS[tok.kind]}>
                          {renderHighlightedText(
                            tok.text,
                            needleLower,
                            isActiveSearchLine,
                            `${idx}-${ti}`,
                          )}
                        </span>
                      ))}
                  {isFolded && foldEnd !== undefined && (
                    <button
                      type="button"
                      onClick={() => toggleFold(idx)}
                      className="ml-1 inline-flex cursor-pointer items-center rounded px-1.5 py-0 font-mono text-[10px] hover:opacity-100"
                      style={{
                        backgroundColor: 'var(--mo-pill-bg)',
                        color: 'var(--mo-fg-muted)',
                      }}
                      title="点击展开"
                    >
                      … {foldEnd - idx} 行 {closingTrim}
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
