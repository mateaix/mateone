import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  FileCode2,
  Folder,
  Hash,
  Loader2,
  MessageSquarePlus,
  PanelLeft,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { copyTextToClipboard } from '../../lib/clipboard';
import {
  fetchCodeFile,
  isAbortError,
  searchProjectCode,
  searchProjectFilesFuzzy,
  searchProjectSymbols,
  type FuzzyFileItem,
  type SearchCodeOptions,
  type SearchMatchItem,
  type WorkspaceSymbolItem,
} from './gitStudioApi';
import { extractPathBasename, formatPathWithLine } from './gitStudioContextHelpers';
import { highlightCodeLine, inferLanguageFromPath } from './syntaxHighlight';

export type GlobalSearchMode = 'all' | 'files' | 'symbols' | 'text';

const SEARCH_MODES: GlobalSearchMode[] = ['all', 'files', 'symbols', 'text'];
const HISTORY_STORAGE_KEY = 'mateone.codeSearch.history.v1';
const MASK_PRESETS = ['*.ts,*.tsx', '*.rs', '*.md', '*.py,*.go', '*.json,*.yaml'];
const MAX_RENDERED_ROWS = 120;

export interface HighlightSegment {
  text: string;
  match: boolean;
}

export function splitByIndices(text: string, indices?: number[]): HighlightSegment[] {
  if (!indices || indices.length === 0) return [{ text, match: false }];
  const chars = Array.from(text);
  const hitSet = new Set(indices);
  const out: HighlightSegment[] = [];
  let buf = '';
  let curMatch = hitSet.has(0);
  for (let i = 0; i < chars.length; i += 1) {
    const isM = hitSet.has(i);
    if (isM !== curMatch && buf.length > 0) {
      out.push({ text: buf, match: curMatch });
      buf = '';
      curMatch = isM;
    }
    buf += chars[i];
  }
  if (buf.length > 0) out.push({ text: buf, match: curMatch });
  return out;
}

export function splitMatchSpan(
  preview: string,
  column?: number,
  matchLen?: number,
): HighlightSegment[] {
  if (!column || !matchLen || column <= 0 || matchLen <= 0) {
    return [{ text: preview, match: false }];
  }
  const chars = Array.from(preview);
  const start = Math.max(0, column - 1);
  const end = Math.min(chars.length, start + matchLen);
  if (start >= end) return [{ text: preview, match: false }];
  const out: HighlightSegment[] = [];
  if (start > 0) out.push({ text: chars.slice(0, start).join(''), match: false });
  out.push({ text: chars.slice(start, end).join(''), match: true });
  if (end < chars.length) out.push({ text: chars.slice(end).join(''), match: false });
  return out;
}

export function groupMatchesByFile(
  matches: SearchMatchItem[],
): Array<{ path: string; items: SearchMatchItem[] }> {
  const map = new Map<string, SearchMatchItem[]>();
  for (const m of matches) {
    let bucket = map.get(m.path);
    if (!bucket) {
      bucket = [];
      map.set(m.path, bucket);
    }
    bucket.push(m);
  }
  return Array.from(map.entries()).map(([path, items]) => ({ path, items }));
}

export function boostFilesByFrecency(
  files: FuzzyFileItem[],
  recentPaths: string[],
): FuzzyFileItem[] {
  if (recentPaths.length === 0 || files.length === 0) return files;
  const boostMap = new Map<string, number>();
  recentPaths.forEach((p, idx) => {
    boostMap.set(p, Math.max(20, 140 - idx * 15));
  });
  return [...files].sort((a, b) => {
    const sa = a.score + (boostMap.get(a.path) ?? 0);
    const sb = b.score + (boostMap.get(b.path) ?? 0);
    return sb - sa || a.path.localeCompare(b.path);
  });
}

function readSearchHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as string[];
      if (Array.isArray(parsed)) return parsed.slice(0, 8);
    }
  } catch {
    // ignore
  }
  return [];
}

function writeSearchHistory(q: string): string[] {
  const clean = q.trim();
  if (!clean) return readSearchHistory();
  const prev = readSearchHistory().filter((x) => x !== clean);
  const next = [clean, ...prev].slice(0, 8);
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function symbolKindStyle(kind: string): { badge: string; color: string } {
  switch (kind) {
    case 'fn':
      return { badge: 'fn', color: '#3b82f6' };
    case 'struct':
    case 'class':
      return { badge: 'S', color: '#10b981' };
    case 'interface':
    case 'trait':
      return { badge: 'I', color: '#8b5cf6' };
    case 'enum':
      return { badge: 'E', color: '#f59e0b' };
    case 'type':
      return { badge: 'T', color: '#06b6d4' };
    case 'const':
      return { badge: 'C', color: '#ec4899' };
    default:
      return { badge: '·', color: '#64748b' };
  }
}

type UnifiedRow =
  | { kind: 'file'; key: string; item: FuzzyFileItem; parsedLine?: number }
  | { kind: 'symbol'; key: string; item: WorkspaceSymbolItem }
  | { kind: 'text'; key: string; item: SearchMatchItem };

export interface CodeGlobalSearchModalProps {
  open: boolean;
  rootPath: string;
  initialMode: GlobalSearchMode;
  initialQuery?: string;
  activeDirScope?: string | null;
  recentPaths?: string[];
  onClose: () => void;
  onOpenFile: (path: string, line?: number) => void;
  onDockToSidebar?: (payload: {
    query: string;
    caseSensitive: boolean;
    wholeWord: boolean;
    isRegex: boolean;
    includeGlob: string;
    matches: SearchMatchItem[];
    truncated: boolean;
  }) => void;
  onSendToChat?: (prompt: string) => void;
  onNotify?: (msg: string, isError?: boolean) => void;
}

export function CodeGlobalSearchModal({
  open,
  rootPath,
  initialMode,
  initialQuery = '',
  activeDirScope,
  recentPaths = [],
  onClose,
  onOpenFile,
  onDockToSidebar,
  onSendToChat,
  onNotify,
}: CodeGlobalSearchModalProps) {
  const [mode, setMode] = useState<GlobalSearchMode>(initialMode);
  const [query, setQuery] = useState(initialQuery);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [isRegex, setIsRegex] = useState(false);
  const [includeGlob, setIncludeGlob] = useState('');
  const [scopeCurrentDir, setScopeCurrentDir] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>(() => readSearchHistory());

  // Stale-while-revalidate results
  const [fileResults, setFileResults] = useState<FuzzyFileItem[]>([]);
  const [parsedLine, setParsedLine] = useState<number | undefined>(undefined);
  const [symbolResults, setSymbolResults] = useState<WorkspaceSymbolItem[]>([]);
  const [textResults, setTextResults] = useState<SearchMatchItem[]>([]);
  const [textTruncated, setTextTruncated] = useState(false);
  const [stats, setStats] = useState<{ elapsedMs: number; filesMatched?: number; scanned?: number; indexed?: number }>({
    elapsedMs: 0,
  });

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [previewLines, setPreviewLines] = useState<{
    path: string;
    startLine: number;
    focusLine?: number;
    lines: string[];
    loading: boolean;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setQuery(initialQuery);
    setSelectedIndex(0);
    setErrorMsg(null);
    setHistory(readSearchHistory());
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 10);
  }, [open, initialMode, initialQuery]);

  useEffect(() => {
    if (!open || !rootPath) return;
    const seq = ++seqRef.current;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const dirFilter = scopeCurrentDir && activeDirScope ? activeDirScope : undefined;
    const qTrim = query.trim();

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        if (mode === 'files') {
          const res = await searchProjectFilesFuzzy(rootPath, qTrim, {
            includeGlob: includeGlob || undefined,
            dir: dirFilter,
            limit: 80,
            signal: ctrl.signal,
          });
          if (seqRef.current !== seq) return;
          setFileResults(boostFilesByFrecency(res.files, recentPaths));
          setParsedLine(res.parsedLine);
          setStats({ elapsedMs: res.elapsedMs, indexed: res.totalIndexed });
          setSelectedIndex(0);
        } else if (mode === 'symbols') {
          const res = await searchProjectSymbols(rootPath, qTrim, {
            dir: dirFilter,
            limit: 80,
            signal: ctrl.signal,
          });
          if (seqRef.current !== seq) return;
          setSymbolResults(res.symbols);
          setStats({ elapsedMs: res.elapsedMs, indexed: res.totalSymbols });
          setSelectedIndex(0);
        } else if (mode === 'text') {
          if (!qTrim) {
            setTextResults([]);
            setTextTruncated(false);
            setStats({ elapsedMs: 0 });
            setLoading(false);
            return;
          }
          const opts: SearchCodeOptions = {
            caseSensitive,
            wholeWord,
            isRegex,
            includeGlob: includeGlob || undefined,
            dir: dirFilter,
            contextLines: 2,
            limit: 200,
            signal: ctrl.signal,
          };
          const res = await searchProjectCode(rootPath, qTrim, opts);
          if (seqRef.current !== seq) return;
          setTextResults(res.matches);
          setTextTruncated(res.truncated);
          setStats({
            elapsedMs: res.elapsedMs ?? 0,
            filesMatched: res.totalFilesMatched,
            scanned: res.scannedFiles,
          });
          setSelectedIndex(0);
        } else {
          // Search Everywhere ('all'): fire files + symbols + text concurrently
          const t0 = performance.now();
          const [fRes, sRes, tRes] = await Promise.all([
            searchProjectFilesFuzzy(rootPath, qTrim, {
              includeGlob: includeGlob || undefined,
              dir: dirFilter,
              limit: 20,
              signal: ctrl.signal,
            }),
            searchProjectSymbols(rootPath, qTrim, {
              dir: dirFilter,
              limit: 20,
              signal: ctrl.signal,
            }),
            qTrim.length >= 2
              ? searchProjectCode(rootPath, qTrim, {
                  caseSensitive,
                  wholeWord,
                  isRegex,
                  includeGlob: includeGlob || undefined,
                  dir: dirFilter,
                  contextLines: 2,
                  limit: 60,
                  signal: ctrl.signal,
                })
              : Promise.resolve(null),
          ]);
          if (seqRef.current !== seq) return;
          setFileResults(boostFilesByFrecency(fRes.files, recentPaths));
          setParsedLine(fRes.parsedLine);
          setSymbolResults(sRes.symbols);
          setTextResults(tRes?.matches ?? []);
          setTextTruncated(Boolean(tRes?.truncated));
          setStats({
            elapsedMs: Math.round(
              Math.max(fRes.elapsedMs, sRes.elapsedMs, tRes?.elapsedMs ?? 0, performance.now() - t0),
            ),
            filesMatched: tRes?.totalFilesMatched,
            indexed: fRes.totalIndexed,
          });
          setSelectedIndex(0);
        }
      } catch (err) {
        if (isAbortError(err) || seqRef.current !== seq) return;
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        if (seqRef.current === seq) {
          setLoading(false);
        }
      }
    }, qTrim.length === 0 ? 10 : 85);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [
    open,
    rootPath,
    mode,
    query,
    caseSensitive,
    wholeWord,
    isRegex,
    includeGlob,
    scopeCurrentDir,
    activeDirScope,
    recentPaths,
  ]);

  const rows = useMemo<UnifiedRow[]>(() => {
    const out: UnifiedRow[] = [];
    if (mode === 'files' || mode === 'all') {
      for (const f of fileResults) {
        out.push({ kind: 'file', key: `f:${f.path}`, item: f, parsedLine });
      }
    }
    if (mode === 'symbols' || mode === 'all') {
      for (const s of symbolResults) {
        out.push({ kind: 'symbol', key: `s:${s.path}:${s.line}:${s.name}`, item: s });
      }
    }
    if (mode === 'text' || mode === 'all') {
      for (const m of textResults) {
        out.push({ kind: 'text', key: `t:${m.path}:${m.line}:${m.column}`, item: m });
      }
    }
    return out.slice(0, MAX_RENDERED_ROWS);
  }, [mode, fileResults, parsedLine, symbolResults, textResults]);

  const selectedRow = rows[selectedIndex] ?? null;

  // Keep selected row scrolled into view
  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-search-row-idx="${selectedIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, open]);

  // Live preview pane: instant 0ms from contextLines for text hits, debounced fetch for files/symbols
  useEffect(() => {
    if (!open || !selectedRow) {
      setPreviewLines(null);
      return;
    }
    if (selectedRow.kind === 'text') {
      const m = selectedRow.item;
      const before = m.beforeLines ?? [];
      const after = m.afterLines ?? [];
      const lines = [...before, m.preview, ...after];
      setPreviewLines({
        path: m.path,
        startLine: Math.max(1, m.line - before.length),
        focusLine: m.line,
        lines,
        loading: false,
      });
      return;
    }

    const targetPath = selectedRow.item.path;
    const targetLine = selectedRow.kind === 'symbol' ? selectedRow.item.line : selectedRow.parsedLine;
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setPreviewLines({
        path: targetPath,
        startLine: 1,
        focusLine: targetLine,
        lines: [],
        loading: true,
      });
      try {
        const res = await fetchCodeFile(rootPath, targetPath, false, ctrl.signal);
        if (res.binary) {
          setPreviewLines({ path: targetPath, startLine: 1, lines: ['[Binary file]'], loading: false });
          return;
        }
        const all = res.content.split(/\r?\n/);
        const center = targetLine && targetLine > 0 ? targetLine - 1 : 0;
        const start = Math.max(0, center - 4);
        const end = Math.min(all.length, start + 14);
        setPreviewLines({
          path: targetPath,
          startLine: start + 1,
          focusLine: targetLine,
          lines: all.slice(start, end),
          loading: false,
        });
      } catch {
        setPreviewLines(null);
      }
    }, 110);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, rootPath, selectedRow]);

  const commitOpenRow = useCallback(
    (row: UnifiedRow | null) => {
      if (!row) return;
      if (query.trim()) {
        setHistory(writeSearchHistory(query));
      }
      if (row.kind === 'file') {
        onOpenFile(row.item.path, row.parsedLine);
      } else if (row.kind === 'symbol') {
        onOpenFile(row.item.path, row.item.line);
      } else {
        onOpenFile(row.item.path, row.item.line);
      }
      onClose();
    },
    [query, onOpenFile, onClose],
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const idx = SEARCH_MODES.indexOf(mode);
      const next = e.shiftKey
        ? SEARCH_MODES[(idx - 1 + SEARCH_MODES.length) % SEARCH_MODES.length]
        : SEARCH_MODES[(idx + 1) % SEARCH_MODES.length];
      setMode(next);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(Math.max(0, rows.length - 1), i + 1));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      commitOpenRow(selectedRow);
    }
  };

  if (!open) return null;

  const previewLang = previewLines ? inferLanguageFromPath(previewLines.path) : undefined;
  const previewPathWithLine = previewLines
    ? formatPathWithLine(previewLines.path, previewLines.focusLine)
    : '';

  return (
    <div
      data-testid="code-global-search-modal"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-14 backdrop-blur-[1px]"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.34)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Mode Tabs + Stats */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
          }}
        >
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'all', label: '全部', hint: '⇧⇧' },
                { id: 'files', label: '文件', hint: '⌘P' },
                { id: 'symbols', label: '符号', hint: '⌘⌥O' },
                { id: 'text', label: '全文', hint: '⌘⇧F' },
              ] as const
            ).map((tabItem) => {
              const active = mode === tabItem.id;
              return (
                <button
                  key={tabItem.id}
                  type="button"
                  data-testid={`global-search-tab-${tabItem.id}`}
                  onClick={() => setMode(tabItem.id)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                    color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                >
                  <span>{tabItem.label}</span>
                  <span className="font-mono text-[9.5px] opacity-55">{tabItem.hint}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {loading && <Loader2 className="h-3 w-3 animate-spin" />}
            <span className="font-mono tabular-nums">
              {mode === 'text'
                ? `${textResults.length}${textTruncated ? '+' : ''} 处 · ${stats.filesMatched ?? 0} 文件 · ${stats.elapsedMs}ms`
                : `${rows.length} 项 · ${stats.indexed ?? 0} 索引 · ${stats.elapsedMs}ms`}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded"
              aria-label="关闭"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Main Search Bar */}
        <div
          className="flex flex-wrap items-center gap-2 border-b px-3 py-2"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          <input
            ref={inputRef}
            data-testid="global-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              mode === 'files'
                ? '输入文件名或 CamelHumps（如 GCRP 或 App.tsx:42）...'
                : mode === 'symbols'
                  ? '搜索函数、结构体、类、接口名...'
                  : mode === 'text'
                    ? '全局全文搜索（支持正则 / 整词 / 文件掩码）...'
                    : 'Search Everywhere：文件、符号、全文（支持 path:line）...'
            }
            className="min-w-[200px] flex-1 bg-transparent text-[13px] outline-none"
            style={{ color: 'var(--mo-fg-primary)' }}
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="cursor-pointer opacity-55 hover:opacity-100"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <div className="flex items-center gap-1 text-[10.5px]">
            {(
              [
                { key: 'aa', active: caseSensitive, label: 'Aa', title: '区分大小写', toggle: () => setCaseSensitive((v) => !v) },
                { key: 'ww', active: wholeWord, label: 'W', title: '全字匹配', toggle: () => setWholeWord((v) => !v) },
                { key: 'rx', active: isRegex, label: '.*', title: '正则表达式', toggle: () => setIsRegex((v) => !v) },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={opt.toggle}
                title={opt.title}
                className="cursor-pointer rounded border px-1.5 py-0.5 font-mono font-semibold transition-colors"
                style={{
                  borderColor: opt.active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  backgroundColor: opt.active ? 'rgba(59, 130, 246, 0.14)' : 'transparent',
                  color: opt.active ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* File Mask & Scope Strip */}
        <div
          className="flex flex-wrap items-center gap-2 border-b px-3 py-1.5 text-[10.5px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
          }}
        >
          <span className="shrink-0" style={{ color: 'var(--mo-fg-muted)' }}>
            掩码
          </span>
          <input
            value={includeGlob}
            onChange={(e) => setIncludeGlob(e.target.value)}
            placeholder="如 *.rs, *.tsx, !*.test.*"
            className="w-40 rounded border bg-transparent px-2 py-0.5 font-mono text-[10.5px] outline-none"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          />
          <div className="flex flex-wrap items-center gap-1">
            {MASK_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setIncludeGlob((cur) => (cur === preset ? '' : preset))}
                className="mo-hover cursor-pointer rounded px-1.5 py-px font-mono text-[9.5px]"
                style={{
                  backgroundColor: includeGlob === preset ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                  color: includeGlob === preset ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {preset}
              </button>
            ))}
          </div>
          {activeDirScope && (
            <button
              type="button"
              onClick={() => setScopeCurrentDir((v) => !v)}
              className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]"
              style={{
                borderColor: scopeCurrentDir ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                backgroundColor: scopeCurrentDir ? 'rgba(59, 130, 246, 0.12)' : 'transparent',
                color: scopeCurrentDir ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
              }}
              title={activeDirScope}
            >
              <Folder className="h-3 w-3" />
              <span className="max-w-[120px] truncate">{scopeCurrentDir ? activeDirScope : '当前目录'}</span>
            </button>
          )}
        </div>

        {/* Recent History Pills when empty */}
        {!query.trim() && history.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-1.5 border-b px-3 py-1.5 text-[10px]"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <span style={{ color: 'var(--mo-fg-muted)' }}>最近：</span>
            {history.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setQuery(h)}
                className="mo-hover cursor-pointer rounded-full border px-2 py-px font-mono"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                {h}
              </button>
            ))}
          </div>
        )}

        {errorMsg && (
          <div className="border-b border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[11px] text-red-600 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Results List (Top Split) */}
        <div
          ref={listRef}
          className="min-h-[160px] flex-1 overflow-y-auto p-1.5"
          style={{ maxHeight: '34vh' }}
        >
          {rows.length === 0 ? (
            <div className="py-10 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {loading ? '正在检索...' : query.trim() ? '无匹配结果' : '输入关键字开始搜索（Tab 切换维度）'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {rows.map((row, idx) => {
                const selected = idx === selectedIndex;
                if (row.kind === 'file') {
                  const segs = splitByIndices(row.item.path, row.item.matchIndices);
                  return (
                    <button
                      key={row.key}
                      type="button"
                      data-search-row-idx={idx}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => commitOpenRow(row)}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px]"
                      style={{
                        backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'transparent',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      <span className="min-w-0 flex-1 truncate font-mono">
                        {segs.map((s, si) =>
                          s.match ? (
                            <mark
                              key={si}
                              className="rounded-sm bg-amber-400/30 font-semibold text-amber-700 dark:text-amber-300"
                            >
                              {s.text}
                            </mark>
                          ) : (
                            <span key={si}>{s.text}</span>
                          ),
                        )}
                      </span>
                      {row.parsedLine && (
                        <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--mo-accent-primary)' }}>
                          :{row.parsedLine}
                        </span>
                      )}
                      <span className="shrink-0 rounded px-1 text-[9.5px] opacity-55" style={{ backgroundColor: 'var(--mo-bg-surface)' }}>
                        文件
                      </span>
                    </button>
                  );
                }

                if (row.kind === 'symbol') {
                  const st = symbolKindStyle(row.item.kind);
                  const segs = splitByIndices(row.item.name, row.item.matchIndices);
                  return (
                    <button
                      key={row.key}
                      type="button"
                      data-search-row-idx={idx}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => commitOpenRow(row)}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px]"
                      style={{
                        backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'transparent',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <span
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded font-mono text-[9px] font-bold"
                        style={{ color: st.color, backgroundColor: `${st.color}1f` }}
                      >
                        {st.badge}
                      </span>
                      <span className="shrink-0 font-mono font-semibold">
                        {segs.map((s, si) =>
                          s.match ? (
                            <mark
                              key={si}
                              className="rounded-sm bg-amber-400/30 text-amber-700 dark:text-amber-300"
                            >
                              {s.text}
                            </mark>
                          ) : (
                            <span key={si}>{s.text}</span>
                          ),
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {extractPathBasename(row.item.path)}:{row.item.line}
                      </span>
                      <span className="shrink-0 rounded px-1 text-[9.5px] opacity-55" style={{ backgroundColor: 'var(--mo-bg-surface)' }}>
                        符号
                      </span>
                    </button>
                  );
                }

                const m = row.item;
                const segs = splitMatchSpan(m.preview, m.column, m.matchLen ?? query.trim().length);
                return (
                  <button
                    key={row.key}
                    type="button"
                    data-search-row-idx={idx}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => commitOpenRow(row)}
                    className="flex w-full cursor-pointer flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left"
                    style={{
                      backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'transparent',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                      <span className="flex min-w-0 items-center gap-1 truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                        <Hash className="h-3 w-3 shrink-0 opacity-55" />
                        <span className="truncate">{m.path}</span>
                      </span>
                      <span className="shrink-0" style={{ color: 'var(--mo-fg-muted)' }}>
                        :{m.line}:{m.column}
                      </span>
                    </div>
                    <div className="truncate pl-4 font-mono text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {segs.map((s, si) =>
                        s.match ? (
                          <mark
                            key={si}
                            className="rounded-sm bg-amber-400/35 px-0.5 font-semibold text-amber-800 dark:text-amber-200"
                          >
                            {s.text}
                          </mark>
                        ) : (
                          <span key={si}>{s.text}</span>
                        ),
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Live Code Preview Pane (Bottom Split) */}
        {previewLines && (
          <div
            data-testid="global-search-preview"
            className="flex flex-col border-t"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-surface)',
            }}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1 text-[10.5px]"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <span className="truncate font-mono font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                {previewPathWithLine || previewLines.path}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void copyTextToClipboard(previewPathWithLine || previewLines.path);
                    onNotify?.('已复制路径');
                  }}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  <Copy className="h-2.5 w-2.5" />
                  复制路径
                </button>
                {onSendToChat && (
                  <button
                    type="button"
                    onClick={() => {
                      const snippet = previewLines.lines.join('\n');
                      onSendToChat(
                        `请帮我分析 \`${previewPathWithLine || previewLines.path}\`：\n\n\`\`\`${previewLang ?? ''}\n${snippet}\n\`\`\``,
                      );
                      onClose();
                    }}
                    className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-accent-primary)' }}
                  >
                    <MessageSquarePlus className="h-2.5 w-2.5" />
                    AI 分析
                  </button>
                )}
                {onDockToSidebar && (mode === 'text' || mode === 'all') && textResults.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onDockToSidebar({
                        query: query.trim(),
                        caseSensitive,
                        wholeWord,
                        isRegex,
                        includeGlob,
                        matches: textResults,
                        truncated: textTruncated,
                      });
                      onClose();
                    }}
                    className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    <PanelLeft className="h-2.5 w-2.5" />
                    固定到侧边栏
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => commitOpenRow(selectedRow)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium text-white"
                  style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                >
                  <Sparkles className="h-2.5 w-2.5" />
                  打开 ↵
                </button>
              </div>
            </div>
            <div className="max-h-36 overflow-auto px-1 py-1 font-mono text-[11px] leading-[1.45]">
              {previewLines.loading ? (
                <div className="flex items-center justify-center py-4" style={{ color: 'var(--mo-fg-muted)' }}>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </div>
              ) : (
                previewLines.lines.map((lnText, i) => {
                  const lnNo = previewLines.startLine + i;
                  const isFocus = lnNo === previewLines.focusLine;
                  return (
                    <div
                      key={lnNo}
                      className="flex items-start px-2"
                      style={{
                        backgroundColor: isFocus ? 'rgba(245, 158, 11, 0.16)' : 'transparent',
                      }}
                    >
                      <span
                        className="mr-3 w-8 shrink-0 select-none text-right text-[10px] opacity-55"
                        style={{ color: isFocus ? '#d97706' : 'var(--mo-fg-muted)' }}
                      >
                        {lnNo}
                      </span>
                      <span
                        className="whitespace-pre"
                        dangerouslySetInnerHTML={{
                          __html: highlightCodeLine(lnText, previewLang),
                        }}
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
