import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Braces, Copy, Download, ExternalLink, Search, Shield, Sparkles, Table2, X } from 'lucide-react';
import type { QueryResult } from './dbApi';

export interface ChartSpec {
  labelColIdx: number;
  numericColIndices: number[];
}

function toFiniteNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function detectChartSpec(result: QueryResult): ChartSpec | null {
  if (result.columns.length < 2 || result.rows.length < 2 || result.rows.length > 30) {
    return null;
  }
  const numericColIndices: number[] = [];
  const preferredNumeric: number[] = [];
  let labelColIdx = -1;

  for (let c = 0; c < result.columns.length; c += 1) {
    let nonNull = 0;
    let numeric = 0;
    for (let r = 0; r < result.rows.length; r += 1) {
      const cell = result.rows[r]?.[c];
      if (cell === null || cell === undefined || cell === '') continue;
      nonNull += 1;
      if (toFiniteNumber(cell) !== null) numeric += 1;
    }
    if (nonNull === 0) continue;
    const isNum = numeric / nonNull >= 0.7;
    if (isNum) {
      numericColIndices.push(c);
      const colName = result.columns[c].toLowerCase();
      if (colName !== 'id' && !colName.endsWith('_id')) {
        preferredNumeric.push(c);
      }
    } else if (labelColIdx === -1) {
      labelColIdx = c;
    }
  }

  const chosenNumeric = preferredNumeric.length > 0 ? preferredNumeric : numericColIndices;
  if (chosenNumeric.length === 0) return null;
  if (labelColIdx === -1) {
    labelColIdx = chosenNumeric.length > 1 ? 0 : result.columns.findIndex((_, i) => i !== chosenNumeric[0]);
  }
  if (labelColIdx < 0) return null;
  const finalNumeric = chosenNumeric.filter((i) => i !== labelColIdx);
  if (finalNumeric.length === 0) return null;
  return { labelColIdx, numericColIndices: finalNumeric };
}

export const RESULT_ROW_HEIGHT = 28;
export const RESULT_VIEWPORT_HEIGHT = 288;
export const RESULT_OVERSCAN = 12;

export interface VirtualWindow {
  start: number;
  end: number;
  topPad: number;
  bottomPad: number;
}

export function computeVirtualWindow(
  totalRows: number,
  scrollTop: number,
  viewportHeight = RESULT_VIEWPORT_HEIGHT,
  rowHeight = RESULT_ROW_HEIGHT,
  overscan = RESULT_OVERSCAN,
): VirtualWindow {
  if (totalRows <= 0) {
    return { start: 0, end: 0, topPad: 0, bottomPad: 0 };
  }
  const safeRowH = Math.max(1, rowHeight);
  const safeScroll = Math.max(0, scrollTop);
  const firstVisible = Math.floor(safeScroll / safeRowH);
  const visibleCount = Math.ceil(viewportHeight / safeRowH);
  const start = Math.max(0, firstVisible - overscan);
  const end = Math.min(totalRows, firstVisible + visibleCount + overscan);
  return {
    start,
    end,
    topPad: start * safeRowH,
    bottomPad: Math.max(0, (totalRows - end) * safeRowH),
  };
}

export function formatResultCell(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function escapeCsv(cell: string): string {
  if (cell.includes(',') || cell.includes('"') || cell.includes('\n')) {
    return `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
}

export function DbQueryResultCard({
  result,
  compact = false,
  connectionId,
  onOpenInConsole,
  onAskAiFollowUp,
}: {
  result: QueryResult;
  compact?: boolean;
  connectionId?: string;
  onOpenInConsole?: (sql: string, connectionId?: string) => void;
  onAskAiFollowUp?: (prompt: string) => void;
}) {
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [filterText, setFilterText] = useState('');
  const deferredFilter = useDeferredValue(filterText);
  const [copied, setCopied] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewMode, setViewMode] = useState<'table' | 'json' | 'chart'>('table');
  const [chartMetricCol, setChartMetricCol] = useState<number | null>(null);
  const [selectedCell, setSelectedCell] = useState<{ col: string; value: string } | null>(null);
  const [cellCopied, setCellCopied] = useState(false);
  const rafRef = useRef<number | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const chartSpec = useMemo(() => detectChartSpec(result), [result]);
  const activeChartMetricIdx = useMemo(() => {
    if (!chartSpec) return null;
    if (chartMetricCol !== null && chartSpec.numericColIndices.includes(chartMetricCol)) {
      return chartMetricCol;
    }
    return chartSpec.numericColIndices[0];
  }, [chartSpec, chartMetricCol]);

  const effectiveViewportHeight = compact ? 224 : RESULT_VIEWPORT_HEIGHT;

  useEffect(() => {
    setScrollTop(0);
    setSelectedCell(null);
    if (viewMode === 'chart' && !chartSpec) {
      setViewMode('table');
    }
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
  }, [result, chartSpec, viewMode]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const filteredRows = useMemo(() => {
    const q = deferredFilter.trim().toLowerCase();
    if (!q) return result.rows;
    return result.rows.filter((row) =>
      row.some((cell) => {
        if (cell === null || cell === undefined) return false;
        const text = typeof cell === 'string' ? cell : formatResultCell(cell);
        return text.toLowerCase().includes(q);
      }),
    );
  }, [result.rows, deferredFilter]);

  const sortedRows = useMemo(() => {
    if (sortCol === null) return filteredRows;
    const copy = [...filteredRows];
    copy.sort((a, b) => {
      const va = a[sortCol];
      const vb = b[sortCol];
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortAsc ? va - vb : vb - va;
      }
      const sa = formatResultCell(va);
      const sb = formatResultCell(vb);
      return sortAsc ? sa.localeCompare(sb) : sb.localeCompare(sa);
    });
    return copy;
  }, [filteredRows, sortCol, sortAsc]);

  const win = useMemo(
    () => computeVirtualWindow(sortedRows.length, scrollTop, effectiveViewportHeight),
    [sortedRows.length, scrollTop, effectiveViewportHeight],
  );

  const visibleSlice = useMemo(
    () => sortedRows.slice(win.start, win.end),
    [sortedRows, win.start, win.end],
  );

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const nextTop = e.currentTarget.scrollTop;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setScrollTop(nextTop);
    });
  };

  const handleSort = (idx: number) => {
    if (sortCol === idx) {
      setSortAsc((v) => !v);
    } else {
      setSortCol(idx);
      setSortAsc(true);
    }
  };

  const triggerDownload = (content: string, mime: string, ext: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `query-result-${Date.now()}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const header = result.columns.map(escapeCsv).join(',');
    const body = sortedRows
      .map((row) => row.map((c) => escapeCsv(formatResultCell(c))).join(','))
      .join('\n');
    triggerDownload(`${header}\n${body}`, 'text/csv;charset=utf-8;', 'csv');
  };

  const rowObjects = useMemo(
    () =>
      sortedRows.slice(0, 200).map((row) => {
        const obj: Record<string, unknown> = {};
        result.columns.forEach((col, i) => {
          obj[col] = row[i];
        });
        return obj;
      }),
    [sortedRows, result.columns],
  );

  const handleExportJson = () => {
    const allObjects = sortedRows.map((row) => {
      const obj: Record<string, unknown> = {};
      result.columns.forEach((col, i) => {
        obj[col] = row[i];
      });
      return obj;
    });
    triggerDownload(JSON.stringify(allObjects, null, 2), 'application/json;charset=utf-8;', 'json');
  };

  const handleExportInsertSql = () => {
    const tableMatch = result.executedSql.match(/\bFROM\s+["'`]?([a-zA-Z0-9_.-]+)["'`]?/i);
    const tbl = tableMatch?.[1] || 'target_table';
    const cols = result.columns.join(', ');
    const stmts = sortedRows.map((row) => {
      const vals = row.map((cell) => {
        if (cell === null || cell === undefined) return 'NULL';
        if (typeof cell === 'number' || typeof cell === 'boolean') return String(cell);
        return `'${formatResultCell(cell).replace(/'/g, "''")}'`;
      });
      return `INSERT INTO ${tbl} (${cols}) VALUES (${vals.join(', ')});`;
    });
    triggerDownload(stmts.join('\n'), 'text/sql;charset=utf-8;', 'sql');
  };

  const handleCopySql = () => {
    navigator.clipboard?.writeText(result.executedSql).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const isFiltered = deferredFilter.trim().length > 0;

  return (
    <div
      className="overflow-hidden rounded-xl border text-xs"
      style={{
        borderColor: 'var(--mo-border-default)',
        backgroundColor: 'var(--mo-bg-surface)',
      }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-elevated)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Table2 className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
          <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            {isFiltered ? `${sortedRows.length}/${result.rowCount}` : result.rowCount} 行
          </span>
          <span style={{ color: 'var(--mo-fg-muted)' }}>{result.elapsedMs} ms</span>
          {result.limitInjected && (
            <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-300">
              Auto LIMIT
            </span>
          )}
          {result.truncated && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-300">
              已截断
            </span>
          )}
          {result.maskedColumns.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
              <Shield className="h-2.5 w-2.5" />
              脱敏 {result.maskedColumns.length} 列
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {result.rowCount > 5 && (
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2 h-3 w-3 opacity-50" />
              <input
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="筛选结果..."
                className="w-28 rounded-md border py-0.5 pr-1.5 pl-6 text-[11px] outline-none sm:w-36"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-primary)',
                }}
              />
            </div>
          )}
          {chartSpec && (
            <button
              type="button"
              data-testid="db-result-chart-toggle"
              onClick={() => setViewMode((v) => (v === 'chart' ? 'table' : 'chart'))}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] hover:opacity-80"
              style={{
                borderColor: viewMode === 'chart' ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                color: viewMode === 'chart' ? 'var(--mo-accent-primary)' : 'var(--mo-fg-secondary)',
                backgroundColor: viewMode === 'chart' ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
              }}
            >
              <BarChart3 className="h-3 w-3" />
              图表
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode((v) => (v === 'json' ? 'table' : 'json'))}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] hover:opacity-80"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <Braces className="h-3 w-3" />
            {viewMode === 'json' ? '表格视图' : 'JSON 视图'}
          </button>
          {onOpenInConsole && (
            <button
              type="button"
              onClick={() => onOpenInConsole(result.executedSql, connectionId)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] hover:opacity-80"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <ExternalLink className="h-3 w-3" />
              控制台打开
            </button>
          )}
          {onAskAiFollowUp && (
            <button
              type="button"
              onClick={() => {
                const sample = sortedRows
                  .slice(0, 5)
                  .map((r) => result.columns.map((c, i) => `${c}=${formatResultCell(r[i])}`).join(', '))
                  .join('\n');
                onAskAiFollowUp(
                  `请基于以下查询结果（共 ${result.rowCount} 行）做进一步下钻分析与结论总结：\nSQL:\n\`\`\`sql\n${result.executedSql}\n\`\`\`\n前 ${Math.min(5, sortedRows.length)} 行样例：\n${sample}`,
                );
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] hover:opacity-80"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-accent-primary)' }}
            >
              <Sparkles className="h-3 w-3" />
              AI 下钻
            </button>
          )}
          <button
            type="button"
            onClick={handleCopySql}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] hover:opacity-80"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <Copy className="h-3 w-3" />
            {copied ? '已复制' : '复制 SQL'}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] hover:opacity-80"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <Download className="h-3 w-3" />
            CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] hover:opacity-80"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            JSON
          </button>
          <button
            type="button"
            onClick={handleExportInsertSql}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] hover:opacity-80"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            SQL
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="overflow-auto"
        style={{ maxHeight: effectiveViewportHeight }}
      >
        {result.columns.length === 0 ? (
          <div className="px-3 py-6 text-center" style={{ color: 'var(--mo-fg-muted)' }}>
            无返回列
          </div>
        ) : viewMode === 'chart' && chartSpec && activeChartMetricIdx !== null ? (
          <div className="space-y-2 p-3" data-testid="db-result-chart-view">
            {chartSpec.numericColIndices.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                <span style={{ color: 'var(--mo-fg-muted)' }}>指标：</span>
                {chartSpec.numericColIndices.map((idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setChartMetricCol(idx)}
                    className="cursor-pointer rounded-full border px-2 py-0.5"
                    style={{
                      borderColor:
                        idx === activeChartMetricIdx ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                      backgroundColor:
                        idx === activeChartMetricIdx ? 'rgba(59, 130, 246, 0.12)' : 'transparent',
                      color:
                        idx === activeChartMetricIdx ? 'var(--mo-accent-primary)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {result.columns[idx]}
                  </button>
                ))}
              </div>
            )}
            {(() => {
              const points = sortedRows.map((row) => ({
                label: formatResultCell(row[chartSpec.labelColIdx]),
                value: toFiniteNumber(row[activeChartMetricIdx]) ?? 0,
              }));
              const maxAbs = Math.max(1e-9, ...points.map((p) => Math.abs(p.value)));
              return (
                <div className="space-y-1.5">
                  {points.map((pt, i) => {
                    const widthPct = Math.max(1.5, (Math.abs(pt.value) / maxAbs) * 100);
                    return (
                      <div key={`${pt.label}-${i}`} className="flex items-center gap-2 text-[11px]">
                        <span
                          className="w-28 shrink-0 truncate text-right font-mono sm:w-36"
                          style={{ color: 'var(--mo-fg-secondary)' }}
                          title={pt.label}
                        >
                          {pt.label}
                        </span>
                        <div
                          className="h-4 min-w-0 flex-1 overflow-hidden rounded"
                          style={{ backgroundColor: 'var(--mo-bg-canvas)' }}
                        >
                          <div
                            className="h-full rounded transition-all"
                            style={{
                              width: `${widthPct.toFixed(1)}%`,
                              backgroundColor: pt.value < 0 ? '#ef4444' : 'var(--mo-accent-primary)',
                            }}
                          />
                        </div>
                        <span
                          className="w-16 shrink-0 text-right font-mono tabular-nums"
                          style={{ color: 'var(--mo-fg-primary)' }}
                        >
                          {Number.isInteger(pt.value) ? pt.value.toLocaleString() : pt.value.toFixed(2)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        ) : viewMode === 'json' ? (
          <pre
            className="p-3 font-mono text-[11px] leading-relaxed"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            {JSON.stringify(rowObjects, null, 2)}
            {sortedRows.length > 200 ? `\n// 仅预览前 200 行，导出 JSON 可获取全部 ${sortedRows.length} 行` : ''}
          </pre>
        ) : (
          <table className="w-full border-collapse text-left font-mono text-[11.5px]">
            <thead
              className="sticky top-0 z-10"
              style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
            >
              <tr>
                <th
                  className="w-10 border-b border-r px-2 py-1.5 text-right text-[10px] font-medium select-none"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-muted)',
                  }}
                >
                  #
                </th>
                {result.columns.map((col, idx) => (
                  <th
                    key={`${col}-${idx}`}
                    onClick={() => handleSort(idx)}
                    className="cursor-pointer border-b px-2.5 py-1 font-semibold whitespace-nowrap select-none hover:opacity-80"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    <div className="flex flex-col leading-tight">
                      <span>
                        {col}
                        {sortCol === idx ? (sortAsc ? ' ↑' : ' ↓') : ''}
                      </span>
                      {result.columnTypes[idx] && (
                        <span
                          className="text-[9px] font-normal uppercase opacity-60"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          {result.columnTypes[idx]}
                        </span>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {win.topPad > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={result.columns.length + 1} style={{ height: win.topPad, padding: 0 }} />
                </tr>
              )}
              {visibleSlice.map((row, localIdx) => {
                const absIdx = win.start + localIdx;
                return (
                  <tr
                    key={absIdx}
                    className="border-b last:border-b-0 hover:bg-black/5 dark:hover:bg-white/5"
                    style={{ borderColor: 'var(--mo-border-default)', height: RESULT_ROW_HEIGHT }}
                  >
                    <td
                      className="border-r px-2 py-1 text-right font-mono text-[10px] tabular-nums select-none"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-muted)',
                        backgroundColor: 'var(--mo-bg-canvas)',
                      }}
                    >
                      {absIdx + 1}
                    </td>
                    {row.map((cell, cIdx) => {
                      const isNull = cell === null || cell === undefined;
                      const isNum = typeof cell === 'number';
                      const formatted = isNull ? 'NULL' : formatResultCell(cell);
                      return (
                        <td
                          key={cIdx}
                          onClick={() =>
                            setSelectedCell({ col: result.columns[cIdx] ?? `col_${cIdx}`, value: formatted })
                          }
                          className={`max-w-[260px] cursor-pointer truncate px-2.5 py-1 whitespace-nowrap ${
                            isNum ? 'text-right tabular-nums' : ''
                          }`}
                          style={{
                            color: isNull ? 'var(--mo-fg-muted)' : 'var(--mo-fg-secondary)',
                          }}
                          title="点击查看完整内容"
                        >
                          {isNull ? (
                            <span
                              className="rounded px-1.5 py-px font-sans text-[9.5px] italic"
                              style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}
                            >
                              NULL
                            </span>
                          ) : (
                            formatted
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {win.bottomPad > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={result.columns.length + 1} style={{ height: win.bottomPad, padding: 0 }} />
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {selectedCell && (
        <div
          data-testid="db-cell-inspector"
          className="space-y-1 border-t px-3 py-2 text-[11px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {selectedCell.col}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(selectedCell.value).catch(() => undefined);
                  setCellCopied(true);
                  window.setTimeout(() => setCellCopied(false), 1200);
                }}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <Copy className="h-2.5 w-2.5" />
                {cellCopied ? '已复制' : '复制'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                aria-label="关闭单元格详情"
                className="cursor-pointer opacity-60 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <pre
            className="max-h-28 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            {(() => {
              const t = selectedCell.value.trim();
              if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
                try {
                  return JSON.stringify(JSON.parse(t), null, 2);
                } catch {
                  return selectedCell.value;
                }
              }
              return selectedCell.value;
            })()}
          </pre>
        </div>
      )}
    </div>
  );
}
