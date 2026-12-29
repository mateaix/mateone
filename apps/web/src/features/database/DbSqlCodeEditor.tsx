import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Code2,
  Loader2,
  Minimize2,
  Play,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  formatDbSql,
  lintDbSql,
  type SqlLintResult,
  type TableDetail,
  type TableSummary,
} from './dbApi';
import { DB_ENGINE_META, type DbEngineId } from './icons/dbIcons';
import {
  extractStatementAtCursor,
  getSqlCompletionContext,
  SQL_FUNCTIONS,
  SQL_KEYWORDS,
  SQL_SNIPPETS,
  tokenizeSql,
  type SqlTokenType,
} from './sqlHighlight';

interface CompletionItem {
  label: string;
  insertText: string;
  kind: 'table' | 'column' | 'function' | 'keyword';
  meta?: string;
}

const TOKEN_CLASS: Record<SqlTokenType, string> = {
  keyword: 'font-semibold text-blue-700 dark:text-sky-300',
  function: 'text-violet-700 dark:text-violet-300',
  string: 'text-emerald-700 dark:text-emerald-300',
  number: 'text-amber-700 dark:text-amber-300',
  comment: 'italic text-slate-500 dark:text-slate-400',
  identifier: 'text-cyan-700 dark:text-cyan-300',
  param: 'text-rose-600 dark:text-rose-300',
  operator: 'text-slate-600 dark:text-slate-300',
  plain: '',
};

export interface DbSqlCodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  onRun: (sqlToRun: string) => void;
  onExplain: (sqlToExplain: string) => void;
  onAskAi?: (sql: string) => void;
  engine: DbEngineId;
  connectionId?: string;
  tables: TableSummary[];
  tableDetails: Record<string, TableDetail>;
  busy?: boolean;
  onCancel?: () => void;
}

export function DbSqlCodeEditor({
  value,
  onChange,
  onRun,
  onExplain,
  onAskAi,
  engine,
  connectionId,
  tables,
  tableDetails,
  busy = false,
  onCancel,
}: DbSqlCodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const lintAbortRef = useRef<AbortController | null>(null);

  const [cursorOffset, setCursorOffset] = useState(0);
  const [selectionRange, setSelectionRange] = useState<[number, number]>([0, 0]);
  const [formatting, setFormatting] = useState(false);
  const [formatError, setFormatError] = useState<string | null>(null);
  const [snippetsOpen, setSnippetsOpen] = useState(false);

  const [lintResult, setLintResult] = useState<SqlLintResult | null>(null);
  const [lintBusy, setLintBusy] = useState(false);

  const [acOpen, setAcOpen] = useState(false);
  const [acIndex, setAcIndex] = useState(0);

  const hasSelection = selectionRange[1] > selectionRange[0];

  const lines = useMemo(() => value.split('\n'), [value]);
  const tokens = useMemo(() => tokenizeSql(value), [value]);

  const { activeLine, activeCol } = useMemo(() => {
    const before = value.slice(0, Math.min(cursorOffset, value.length));
    const parts = before.split('\n');
    return {
      activeLine: parts.length,
      activeCol: parts[parts.length - 1].length + 1,
    };
  }, [value, cursorOffset]);

  // Debounced live Rust AST lint
  useEffect(() => {
    const trimmed = value.trim();
    lintAbortRef.current?.abort();
    if (!trimmed) {
      setLintResult(null);
      setLintBusy(false);
      return;
    }
    const ctrl = new AbortController();
    lintAbortRef.current = ctrl;
    const timer = window.setTimeout(() => {
      setLintBusy(true);
      void lintDbSql(trimmed, { engine, connectionId }, ctrl.signal)
        .then((res) => {
          if (!ctrl.signal.aborted) {
            setLintResult(res);
          }
        })
        .catch(() => {
          // Ignore transient network/abort errors during typing
        })
        .finally(() => {
          if (lintAbortRef.current === ctrl) {
            setLintBusy(false);
          }
        });
    }, 280);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [value, engine, connectionId]);

  const completionCtx = useMemo(
    () => getSqlCompletionContext(value, cursorOffset),
    [value, cursorOffset],
  );

  const completionItems = useMemo<CompletionItem[]>(() => {
    const prefixLower = completionCtx.prefix.toLowerCase();
    const out: CompletionItem[] = [];
    const seen = new Set<string>();
    const push = (item: CompletionItem) => {
      const k = `${item.kind}:${item.label.toLowerCase()}`;
      if (seen.has(k)) return;
      seen.add(k);
      out.push(item);
    };

    const addTables = () => {
      for (const tb of tables) {
        if (!prefixLower || tb.name.toLowerCase().includes(prefixLower)) {
          push({
            label: tb.name,
            insertText: tb.name,
            kind: 'table',
            meta: tb.estimatedRows !== undefined ? `~${tb.estimatedRows} 行` : tb.tableType,
          });
        }
      }
    };

    const addColumns = () => {
      const qualifierLower = completionCtx.qualifier?.toLowerCase();
      for (const detail of Object.values(tableDetails)) {
        if (qualifierLower) {
          const matchesTable = detail.name.toLowerCase() === qualifierLower;
          const matchesPrefix = detail.name.toLowerCase().startsWith(qualifierLower);
          if (!matchesTable && !matchesPrefix && Object.keys(tableDetails).length > 1) {
            continue;
          }
        }
        for (const col of detail.columns) {
          if (!prefixLower || col.name.toLowerCase().includes(prefixLower)) {
            push({
              label: col.name,
              insertText: col.name,
              kind: 'column',
              meta: `${col.isPrimaryKey ? 'PK · ' : ''}${col.dataType}`,
            });
          }
        }
      }
    };

    const addKeywords = () => {
      for (const kw of SQL_KEYWORDS) {
        if (!prefixLower || kw.toLowerCase().startsWith(prefixLower)) {
          push({ label: kw, insertText: kw, kind: 'keyword' });
        }
      }
    };

    const addFunctions = () => {
      for (const fn of SQL_FUNCTIONS) {
        if (!prefixLower || fn.toLowerCase().startsWith(prefixLower)) {
          push({ label: `${fn}()`, insertText: `${fn}(`, kind: 'function' });
        }
      }
    };

    if (completionCtx.qualifier) {
      addColumns();
    } else if (completionCtx.mode === 'table') {
      addTables();
      addKeywords();
    } else if (completionCtx.mode === 'column') {
      addColumns();
      addFunctions();
      addTables();
      addKeywords();
    } else {
      addKeywords();
      addTables();
      addColumns();
      addFunctions();
    }

    return out.slice(0, 14);
  }, [completionCtx, tables, tableDetails]);

  const syncScroll = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = ta.scrollTop;
      highlightRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  }, []);

  const updateCursor = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    setCursorOffset(ta.selectionStart ?? 0);
    setSelectionRange([ta.selectionStart ?? 0, ta.selectionEnd ?? 0]);
  }, []);

  const resolveRunnableSql = useCallback(() => {
    const ta = textareaRef.current;
    if (ta && ta.selectionEnd > ta.selectionStart) {
      return value.slice(ta.selectionStart, ta.selectionEnd).trim();
    }
    return extractStatementAtCursor(value, ta?.selectionStart ?? cursorOffset);
  }, [value, cursorOffset]);

  const handleFormat = useCallback(
    async (compact = false) => {
      if (!value.trim() || formatting) return;
      setFormatting(true);
      setFormatError(null);
      try {
        const res = await formatDbSql(value, engine, compact);
        onChange(res.formattedSql);
      } catch (e) {
        setFormatError(e instanceof Error ? e.message : String(e));
      } finally {
        setFormatting(false);
      }
    },
    [value, engine, formatting, onChange],
  );

  const acceptCompletion = useCallback(
    (item: CompletionItem) => {
      const start = completionCtx.startOffset;
      const end = cursorOffset;
      const next = `${value.slice(0, start)}${item.insertText}${value.slice(end)}`;
      onChange(next);
      setAcOpen(false);
      setAcIndex(0);
      const nextPos = start + item.insertText.length;
      window.requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (ta) {
          ta.focus();
          ta.setSelectionRange(nextPos, nextPos);
          setCursorOffset(nextPos);
          setSelectionRange([nextPos, nextPos]);
        }
      });
    },
    [completionCtx.startOffset, cursorOffset, value, onChange],
  );

  const toggleLineComment = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? 0;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const rawLineEnd = value.indexOf('\n', end);
    const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;
    const block = value.slice(lineStart, lineEnd);
    const blockLines = block.split('\n');
    const allCommented = blockLines.every((l) => l.trimStart().startsWith('-- '));
    const toggled = blockLines
      .map((l) => (allCommented ? l.replace(/^(\s*)-- /, '$1') : `-- ${l}`))
      .join('\n');
    const next = `${value.slice(0, lineStart)}${toggled}${value.slice(lineEnd)}`;
    onChange(next);
    window.requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(lineStart, lineStart + toggled.length);
      updateCursor();
    });
  }, [value, onChange, updateCursor]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Autocomplete navigation
    if (acOpen && completionItems.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcIndex((i) => (i + 1) % completionItems.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcIndex((i) => (i - 1 + completionItems.length) % completionItems.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        acceptCompletion(completionItems[acIndex] ?? completionItems[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAcOpen(false);
        return;
      }
    }

    // Manual trigger autocomplete
    if (e.ctrlKey && e.key === ' ') {
      e.preventDefault();
      setAcIndex(0);
      setAcOpen(true);
      return;
    }

    // Run statement / selection
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      const target = resolveRunnableSql();
      if (target) onRun(target);
      return;
    }

    // Format SQL (Cmd/Ctrl + Shift + F)
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      void handleFormat(false);
      return;
    }

    // Toggle -- comment (Cmd/Ctrl + /)
    if ((e.metaKey || e.ctrlKey) && e.key === '/') {
      e.preventDefault();
      toggleLineComment();
      return;
    }

    // Tab indents 2 spaces
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? 0;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(next);
      window.requestAnimationFrame(() => {
        ta.setSelectionRange(start + 2, start + 2);
        updateCursor();
      });
      return;
    }

    // Auto-close brackets & quotes
    const closeMap: Record<string, string> = { '(': ')', "'": "'", '"': '"' };
    if (closeMap[e.key] && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const ta = e.currentTarget;
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? 0;
      if (start === end) {
        const nextChar = value[start];
        if (nextChar !== e.key) {
          e.preventDefault();
          const pair = `${e.key}${closeMap[e.key]}`;
          const next = `${value.slice(0, start)}${pair}${value.slice(end)}`;
          onChange(next);
          window.requestAnimationFrame(() => {
            ta.setSelectionRange(start + 1, start + 1);
            updateCursor();
          });
        }
      }
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    const pos = e.target.selectionStart ?? nextVal.length;
    onChange(nextVal);
    setCursorOffset(pos);
    setSelectionRange([pos, e.target.selectionEnd ?? pos]);
    setFormatError(null);
    const ctx = getSqlCompletionContext(nextVal, pos);
    if (ctx.qualifier !== undefined || ctx.prefix.length >= 2) {
      setAcIndex(0);
      setAcOpen(true);
    } else {
      setAcOpen(false);
    }
  };

  const errorLine = lintResult && !lintResult.valid ? lintResult.errorLine ?? null : null;

  return (
    <div
      data-testid="db-sql-code-editor"
      className="relative flex flex-col overflow-hidden rounded-xl border"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      {/* Mini Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1.5 text-[11px]"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-medium"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <Code2 className="h-3 w-3" />
            {DB_ENGINE_META[engine]?.label ?? engine}
          </span>

          <button
            type="button"
            data-testid="sql-format-btn"
            disabled={formatting || !value.trim()}
            onClick={() => void handleFormat(false)}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-medium disabled:opacity-45"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
            title="Rust sqlparser 美化 SQL (⌘⇧F)"
          >
            {formatting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
            美化
          </button>

          <button
            type="button"
            data-testid="sql-compact-btn"
            disabled={formatting || !value.trim()}
            onClick={() => void handleFormat(true)}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 disabled:opacity-45"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
            title="压缩 SQL 为单行"
          >
            <Minimize2 className="h-3 w-3" />
            压缩
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setSnippetsOpen((v) => !v)}
              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              快捷片段
              <ChevronDown className="h-3 w-3" />
            </button>
            {snippetsOpen && (
              <div
                className="absolute left-0 top-full z-30 mt-1 w-48 overflow-hidden rounded-lg border py-1 shadow-lg"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                {SQL_SNIPPETS.map((sn) => (
                  <button
                    key={sn.id}
                    type="button"
                    onClick={() => {
                      onChange(sn.sql);
                      setSnippetsOpen(false);
                      textareaRef.current?.focus();
                    }}
                    className="mo-hover flex w-full cursor-pointer items-center px-3 py-1.5 text-left text-[11px]"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  >
                    {sn.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {onAskAi && (
            <button
              type="button"
              onClick={() => onAskAi(resolveRunnableSql() || value)}
              disabled={!value.trim()}
              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 disabled:opacity-45"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-accent-primary)',
              }}
            >
              <Sparkles className="h-3 w-3" />
              交给 AI 优化
            </button>
          )}
          <button
            type="button"
            disabled={!value}
            onClick={() => {
              onChange('');
              setFormatError(null);
              textareaRef.current?.focus();
            }}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 disabled:opacity-45"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-muted)',
            }}
            title="清空编辑器"
          >
            <Trash2 className="h-3 w-3" />
            清空
          </button>
        </div>
      </div>

      {formatError && (
        <div className="border-b border-red-500/30 bg-red-500/10 px-3 py-1 text-[11px] text-red-600 dark:text-red-300">
          格式化失败：{formatError}
        </div>
      )}

      {/* Editor body: Gutter + Highlight overlay + Textarea */}
      <div className="relative flex h-[176px] min-h-[120px] resize-y overflow-hidden">
        {/* Line number gutter */}
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-10 shrink-0 select-none overflow-hidden border-r py-3 pr-2 text-right font-mono text-[12px] leading-[1.65]"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          {lines.map((_, idx) => {
            const lineNum = idx + 1;
            const isErr = errorLine === lineNum;
            const isAct = activeLine === lineNum;
            return (
              <div
                key={lineNum}
                className="relative flex items-center justify-end gap-1"
                style={{
                  color: isErr
                    ? '#ef4444'
                    : isAct
                      ? 'var(--mo-fg-primary)'
                      : 'var(--mo-fg-muted)',
                  fontWeight: isErr || isAct ? 600 : 400,
                }}
              >
                {isErr && <span className="h-1.5 w-1.5 rounded-full bg-red-500" />}
                <span>{lineNum}</span>
              </div>
            );
          })}
        </div>

        {/* Overlay container */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <pre
            ref={highlightRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 m-0 overflow-hidden p-3 font-mono text-[12.5px] leading-[1.65] whitespace-pre"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            {tokens.map((tok, idx) => (
              <span key={idx} className={TOKEN_CLASS[tok.type]}>
                {tok.value}
              </span>
            ))}
            {value.endsWith('\n') ? ' ' : ''}
          </pre>

          <textarea
            ref={textareaRef}
            data-testid="sql-code-textarea"
            value={value}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onScroll={syncScroll}
            onClick={updateCursor}
            onKeyUp={updateCursor}
            onSelect={updateCursor}
            onBlur={() => window.setTimeout(() => setAcOpen(false), 140)}
            placeholder="输入 SQL（⌘↵ 执行当前语句/选中内容 · ⌘⇧F Rust 美化 · Ctrl+Space 补全）"
            className="absolute inset-0 m-0 h-full w-full resize-none overflow-auto bg-transparent p-3 font-mono text-[12.5px] leading-[1.65] whitespace-pre text-transparent outline-none selection:bg-blue-500/25"
            style={{ caretColor: 'var(--mo-fg-primary)' }}
          />

          {/* Floating autocomplete popover */}
          {acOpen && completionItems.length > 0 && (
            <div
              data-testid="sql-autocomplete-popover"
              className="absolute left-3 top-10 z-30 max-h-52 w-72 overflow-y-auto rounded-lg border py-1 shadow-xl"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              {completionItems.map((item, idx) => (
                <button
                  key={`${item.kind}-${item.label}`}
                  type="button"
                  onMouseDown={(ev) => {
                    ev.preventDefault();
                    acceptCompletion(item);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1 text-left font-mono text-[11px]"
                  style={{
                    backgroundColor: idx === acIndex ? 'rgba(59,130,246,0.16)' : 'transparent',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="rounded px-1 py-px text-[9px] font-sans uppercase"
                      style={{
                        backgroundColor: 'var(--mo-bg-canvas)',
                        color:
                          item.kind === 'table'
                            ? '#0284c7'
                            : item.kind === 'column'
                              ? '#059669'
                              : item.kind === 'function'
                                ? '#7c3aed'
                                : '#64748b',
                      }}
                    >
                      {item.kind === 'table'
                        ? '表'
                        : item.kind === 'column'
                          ? '列'
                          : item.kind === 'function'
                            ? '函'
                            : '词'}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.meta && (
                    <span className="shrink-0 truncate font-sans text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {item.meta}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Live Rust AST Status & Run Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1.5 text-[11px]"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        {/* Left: AST Lint status */}
        <div data-testid="sql-lint-status" className="flex min-w-0 flex-1 items-center gap-1.5">
          {lintBusy ? (
            <span className="inline-flex items-center gap-1" style={{ color: 'var(--mo-fg-muted)' }}>
              <Loader2 className="h-3 w-3 animate-spin" />
              AST 校验中…
            </span>
          ) : !lintResult || !value.trim() ? (
            <span style={{ color: 'var(--mo-fg-muted)' }}>就绪 · Rust sqlparser AST 护栏</span>
          ) : !lintResult.valid ? (
            <span className="inline-flex min-w-0 items-center gap-1 text-red-600 dark:text-red-300" title={lintResult.errorMessage}>
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                语法错误
                {lintResult.errorLine ? ` (L${lintResult.errorLine}${lintResult.errorColumn ? `:C${lintResult.errorColumn}` : ''})` : ''}
                ：{lintResult.errorMessage}
              </span>
            </span>
          ) : lintResult.analysis.classification === 'safe_read' ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>AST 通过 · 只读安全</span>
              {lintResult.analysis.limitInjected && (
                <span className="rounded bg-blue-500/12 px-1.5 py-px text-[10px] font-medium text-blue-600 dark:text-blue-300">
                  Auto LIMIT
                </span>
              )}
              {lintResult.statementCount > 1 && (
                <span className="text-[10px] opacity-80">{lintResult.statementCount} 条语句</span>
              )}
            </span>
          ) : lintResult.analysis.classification === 'guarded_write' ? (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-300">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span>受控写入 · 需审批后执行</span>
            </span>
          ) : (
            <span className="inline-flex min-w-0 items-center gap-1 text-red-600 dark:text-red-300">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                高危拦截：{lintResult.analysis.blockReason || lintResult.analysis.statementKind}
              </span>
            </span>
          )}
        </div>

        {/* Right: Position + Execute actions */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="hidden font-mono text-[10.5px] sm:inline" style={{ color: 'var(--mo-fg-muted)' }}>
            Ln {activeLine}, Col {activeCol}
          </span>
          {busy && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="cursor-pointer rounded-lg border border-red-500/40 px-2.5 py-1 text-[11px] font-medium text-red-500 hover:bg-red-500/10"
            >
              取消
            </button>
          )}
          <button
            type="button"
            onClick={() => onExplain(resolveRunnableSql())}
            disabled={busy || !connectionId || !value.trim()}
            className="mo-hover cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-medium disabled:opacity-45"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            EXPLAIN 计划
          </button>
          <button
            type="button"
            data-testid="sql-run-btn"
            onClick={() => onRun(resolveRunnableSql())}
            disabled={busy || !connectionId || !value.trim()}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-45"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
            {hasSelection ? '执行选中' : '执行只读查询'}
          </button>
        </div>
      </div>
    </div>
  );
}
