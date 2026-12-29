import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Code2,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Table2,
} from 'lucide-react';
import {
  runDbReadonlyQuery,
  type QueryResult,
  type TableDetail,
  type TableSummary,
} from './dbApi';
import { buildBrowseTableQuery, formatBytes, formatRowCount } from './dbFormatters';
import { DbQueryResultCard } from './DbQueryResultCard';
import type { DbEngineId } from './icons/dbIcons';

export function DbTableDataBrowser({
  connectionId,
  connectionName,
  engine,
  table,
  tableDetail,
  onOpenInSqlConsole,
  onAskAi,
}: {
  connectionId: string;
  connectionName?: string;
  engine: DbEngineId;
  table: TableSummary | null;
  tableDetail: TableDetail | null;
  onOpenInSqlConsole: (sql: string) => void;
  onAskAi?: (prompt: string) => void;
}) {
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [whereDraft, setWhereDraft] = useState('');
  const [appliedWhere, setAppliedWhere] = useState('');
  const [sortCol, setSortCol] = useState('');
  const [sortDir, setSortDir] = useState<'ASC' | 'DESC'>('ASC');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [lastSql, setLastSql] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const isRedis = engine === 'redis' || engine === 'valkey';
  const isDocEngine = engine === 'mongodb' || engine === 'elasticsearch';

  useEffect(() => {
    setPage(0);
    setWhereDraft('');
    setAppliedWhere('');
    setSortCol('');
    setSortDir('ASC');
    setResult(null);
    setError(null);
  }, [connectionId, table?.schema, table?.name]);

  const loadPage = useCallback(async () => {
    if (!connectionId || !table) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const sql = buildBrowseTableQuery(engine, table.schema, table.name, {
      limit: pageSize,
      offset: page * pageSize,
      whereClause: appliedWhere,
      sortCol: isDocEngine || isRedis ? '' : sortCol,
      sortDir,
    });
    setLastSql(sql);
    setLoading(true);
    setError(null);
    try {
      const res = await runDbReadonlyQuery(connectionId, sql, pageSize, ctrl.signal);
      if (abortRef.current === ctrl) {
        setResult(res);
      }
    } catch (e) {
      const aborted =
        e instanceof DOMException
          ? e.name === 'AbortError'
          : e instanceof Error && e.name === 'AbortError';
      if (!aborted && abortRef.current === ctrl) {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, [connectionId, engine, table, page, pageSize, appliedWhere, sortCol, sortDir, isDocEngine, isRedis]);

  useEffect(() => {
    void loadPage();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadPage]);

  if (!table) {
    return (
      <div
        className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 text-center text-xs"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-surface)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        <Table2 className="h-6 w-6 opacity-45" />
        <span>在左侧对象浏览器点击任意表 / 集合 / 索引，即可分页浏览数据。</span>
      </div>
    );
  }

  const fullName = table.schema ? `${table.schema}.${table.name}` : table.name;
  const hasNextPage = Boolean(result && (result.truncated || result.rowCount >= pageSize));

  return (
    <div className="space-y-2.5 text-xs" data-testid="db-table-data-browser">
      {/* Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-surface)',
        }}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Table2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />
          <span className="truncate font-mono font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {fullName}
          </span>
          {table.estimatedRows !== undefined && table.estimatedRows !== null && (
            <span
              className="rounded-full px-1.5 py-px font-mono text-[10px]"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}
            >
              ~{formatRowCount(table.estimatedRows)} 行
            </span>
          )}
          {table.sizeBytes !== undefined && table.sizeBytes !== null && (
            <span
              className="rounded-full px-1.5 py-px font-mono text-[10px]"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}
            >
              {formatBytes(table.sizeBytes)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenInSqlConsole(lastSql)}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <Code2 className="h-3 w-3" />
            SQL 打开
          </button>
          {onAskAi && (
            <button
              type="button"
              onClick={() =>
                onAskAi(
                  `${connectionName ? `@db:${connectionName} ` : ''}请分析表 \`${fullName}\` 当前查询的数据分布与异常点：\n\`\`\`sql\n${lastSql}\n\`\`\``,
                )
              }
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-white hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Sparkles className="h-3 w-3" />
              AI 分析
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadPage()}
            disabled={loading}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>
      </div>

      {/* Filter / Sort / Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!isRedis ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(0);
              setAppliedWhere(whereDraft.trim());
            }}
            className="flex min-w-[220px] flex-1 items-center gap-1.5"
          >
            <div
              className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-lg border px-2"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
              }}
            >
              <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
              <input
                value={whereDraft}
                onChange={(e) => setWhereDraft(e.target.value)}
                placeholder={
                  isDocEngine
                    ? '过滤 JSON（如 {"status":"active"}）'
                    : "WHERE 条件（如 status = 'active'）"
                }
                className="w-full min-w-0 bg-transparent font-mono text-[11px] outline-none"
                style={{ color: 'var(--mo-fg-primary)' }}
              />
            </div>
            <button
              type="submit"
              className="mo-hover h-7 shrink-0 cursor-pointer rounded-lg border px-2.5 text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              筛选
            </button>
          </form>
        ) : (
          <div />
        )}

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {!isDocEngine && !isRedis && tableDetail && tableDetail.columns.length > 0 && (
            <>
              <select
                value={sortCol}
                onChange={(e) => {
                  setSortCol(e.target.value);
                  setPage(0);
                }}
                className="h-7 rounded-lg border px-2 font-mono text-[11px] outline-none"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <option value="">默认排序</option>
                {tableDetail.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              {sortCol && (
                <button
                  type="button"
                  onClick={() => setSortDir((d) => (d === 'ASC' ? 'DESC' : 'ASC'))}
                  className="mo-hover inline-flex h-7 cursor-pointer items-center gap-0.5 rounded-lg border px-1.5"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  {sortDir === 'ASC' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                  {sortDir}
                </button>
              )}
            </>
          )}

          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value) || 50);
              setPage(0);
            }}
            className="h-7 rounded-lg border px-2 font-mono text-[11px] outline-none"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-surface)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {[50, 100, 200].map((sz) => (
              <option key={sz} value={sz}>
                {sz}/页
              </option>
            ))}
          </select>

          <div
            className="inline-flex h-7 items-center overflow-hidden rounded-lg border"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
          >
            <button
              type="button"
              disabled={page <= 0 || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="mo-hover inline-flex h-full cursor-pointer items-center px-1.5 disabled:opacity-35"
              title="上一页"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span
              className="border-x px-2 font-mono text-[10.5px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              第 {page + 1} 页
            </span>
            <button
              type="button"
              disabled={!hasNextPage || loading || isRedis}
              onClick={() => setPage((p) => p + 1)}
              className="mo-hover inline-flex h-full cursor-pointer items-center px-1.5 disabled:opacity-35"
              title="下一页"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-[11.5px] text-red-600 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && !result ? (
        <div
          className="flex min-h-[220px] items-center justify-center gap-2 rounded-xl border"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          正在加载第 {page + 1} 页数据...
        </div>
      ) : result ? (
        <DbQueryResultCard
          result={result}
          connectionId={connectionId}
          onOpenInConsole={onOpenInSqlConsole}
          onAskAiFollowUp={
            onAskAi
              ? (prompt) => onAskAi(connectionName ? `@db:${connectionName} ${prompt}` : prompt)
              : undefined
          }
        />
      ) : null}
    </div>
  );
}
