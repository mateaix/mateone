import { useState } from 'react';
import {
  Code2,
  Columns3,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Sparkles,
  Table2,
} from 'lucide-react';
import type { TableDetail } from './dbApi';
import { formatBytes, formatRowCount } from './dbFormatters';
import type { DbEngineId } from './icons/dbIcons';

type StructureTab = 'columns' | 'indexes' | 'foreignKeys' | 'ddl';

export function DbTableStructurePanel({
  detail,
  loading,
  engine,
  connectionName,
  onJumpToTable,
  onInsertToken,
  onBrowseData,
  onAskAiReview,
}: {
  detail: TableDetail | null;
  loading: boolean;
  engine: DbEngineId;
  connectionName?: string;
  onJumpToTable?: (tableName: string) => void;
  onInsertToken?: (token: string) => void;
  onBrowseData?: () => void;
  onAskAiReview?: (prompt: string) => void;
}) {
  const [subTab, setSubTab] = useState<StructureTab>('columns');
  const [copiedDdl, setCopiedDdl] = useState(false);

  if (loading) {
    return (
      <div
        className="flex min-h-[260px] items-center justify-center gap-2 rounded-xl border text-xs"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-surface)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        <Loader2 className="h-4 w-4 animate-spin" />
        正在加载表结构...
      </div>
    );
  }

  if (!detail) {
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
        <span>在左侧对象浏览器选择一张表或索引，查看字段、索引、外键与 DDL。</span>
      </div>
    );
  }

  const fullName = detail.schema ? `${detail.schema}.${detail.name}` : detail.name;

  const handleCopyDdl = () => {
    if (!detail.ddl) return;
    navigator.clipboard?.writeText(detail.ddl).catch(() => undefined);
    setCopiedDdl(true);
    window.setTimeout(() => setCopiedDdl(false), 1200);
  };

  return (
    <div
      data-testid="db-table-structure-panel"
      className="flex flex-col overflow-hidden rounded-xl border text-xs"
      style={{
        borderColor: 'var(--mo-border-default)',
        backgroundColor: 'var(--mo-bg-surface)',
      }}
    >
      {/* Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-elevated)',
        }}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Table2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />
            <span className="truncate font-mono text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {fullName}
            </span>
            <span
              className="rounded-full px-1.5 py-px font-mono text-[10px]"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}
            >
              {detail.columns.length} 列 · {detail.indexes.length} 索引 · {detail.foreignKeys.length} 外键
            </span>
            {detail.estimatedRows !== undefined && detail.estimatedRows !== null && (
              <span
                className="rounded-full px-1.5 py-px font-mono text-[10px]"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-secondary)' }}
              >
                ~{formatRowCount(detail.estimatedRows)} 行
              </span>
            )}
            {detail.sizeBytes !== undefined && detail.sizeBytes !== null && (
              <span
                className="rounded-full px-1.5 py-px font-mono text-[10px]"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-secondary)' }}
              >
                {formatBytes(detail.sizeBytes)}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {onBrowseData && (
            <button
              type="button"
              onClick={onBrowseData}
              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              浏览数据
            </button>
          )}
          {onAskAiReview && (
            <button
              type="button"
              onClick={() => {
                const colLines = detail.columns
                  .slice(0, 40)
                  .map((c) => `- ${c.name}: ${c.dataType}${c.isPrimaryKey ? ' PK' : ''}${c.nullable ? '' : ' NOT NULL'}`)
                  .join('\n');
                onAskAiReview(
                  `${connectionName ? `@db:${connectionName} ` : ''}请评审 ${engine} 表 \`${fullName}\` 的字段类型、索引覆盖与规范性，给出优化建议：\n${detail.ddl ? `\`\`\`sql\n${detail.ddl}\n\`\`\`` : colLines}`,
                );
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Sparkles className="h-3 w-3" />
              AI 评审
            </button>
          )}
        </div>
      </div>

      {/* Sub-tabs */}
      <div
        className="flex items-center gap-1 border-b px-3 py-1.5"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-canvas)',
        }}
      >
        {(
          [
            { id: 'columns', label: `字段 (${detail.columns.length})`, icon: Columns3 },
            { id: 'indexes', label: `索引 (${detail.indexes.length})`, icon: KeyRound },
            { id: 'foreignKeys', label: `外键 (${detail.foreignKeys.length})`, icon: Link2 },
            { id: 'ddl', label: 'DDL', icon: Code2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              <Icon className="h-3 w-3" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Tab body */}
      <div className="max-h-[420px] overflow-auto">
        {subTab === 'columns' && (
          <table className="w-full border-collapse text-left font-mono text-[11px]">
            <thead
              className="sticky top-0 z-10"
              style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
            >
              <tr>
                {['字段名', '类型', '键', '可空', '默认值', '备注'].map((h) => (
                  <th
                    key={h}
                    className="border-b px-3 py-1.5 font-sans text-[10.5px] font-semibold"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {detail.columns.map((col) => (
                <tr
                  key={col.name}
                  className="border-b last:border-b-0 hover:bg-black/5 dark:hover:bg-white/5"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <td className="px-3 py-1.5" style={{ color: 'var(--mo-fg-primary)' }}>
                    {onInsertToken ? (
                      <button
                        type="button"
                        onClick={() => onInsertToken(col.name)}
                        title="点击插入到 SQL 编辑器"
                        className="cursor-pointer font-semibold hover:text-blue-500 hover:underline"
                      >
                        {col.name}
                      </button>
                    ) : (
                      <span className="font-semibold">{col.name}</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5" style={{ color: 'var(--mo-accent-primary)' }}>
                    {col.dataType}
                  </td>
                  <td className="px-3 py-1.5">
                    {col.isPrimaryKey && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-px font-sans text-[9.5px] font-semibold text-amber-600 dark:text-amber-300">
                        PK
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 font-sans text-[10.5px]" style={{ color: col.nullable ? 'var(--mo-fg-muted)' : 'var(--mo-fg-primary)' }}>
                    {col.nullable ? 'NULL' : 'NOT NULL'}
                  </td>
                  <td className="max-w-[160px] truncate px-3 py-1.5" style={{ color: 'var(--mo-fg-muted)' }} title={col.defaultValue ?? ''}>
                    {col.defaultValue ?? '—'}
                  </td>
                  <td className="max-w-[200px] truncate px-3 py-1.5 font-sans" style={{ color: 'var(--mo-fg-muted)' }} title={col.comment ?? ''}>
                    {col.comment ?? ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {subTab === 'indexes' && (
          detail.indexes.length === 0 ? (
            <div className="px-4 py-8 text-center" style={{ color: 'var(--mo-fg-muted)' }}>
              当前对象未返回索引信息
            </div>
          ) : (
            <table className="w-full border-collapse text-left font-mono text-[11px]">
              <thead className="sticky top-0" style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
                <tr>
                  {['索引名', '列', '属性', '类型'].map((h) => (
                    <th
                      key={h}
                      className="border-b px-3 py-1.5 font-sans text-[10.5px] font-semibold"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {detail.indexes.map((idx) => (
                  <tr
                    key={idx.name}
                    className="border-b last:border-b-0"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <td className="px-3 py-1.5 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {idx.name}
                    </td>
                    <td className="px-3 py-1.5" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {idx.columns.length > 0 ? idx.columns.join(', ') : '—'}
                    </td>
                    <td className="px-3 py-1.5">
                      <div className="flex flex-wrap gap-1 font-sans">
                        {idx.primary && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-px text-[9.5px] font-semibold text-amber-600 dark:text-amber-300">
                            PRIMARY
                          </span>
                        )}
                        {idx.unique && !idx.primary && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-px text-[9.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                            UNIQUE
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-1.5 uppercase" style={{ color: 'var(--mo-fg-muted)' }}>
                      {idx.indexType ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {subTab === 'foreignKeys' && (
          detail.foreignKeys.length === 0 ? (
            <div className="px-4 py-8 text-center" style={{ color: 'var(--mo-fg-muted)' }}>
              当前表无显式外键约束
            </div>
          ) : (
            <table className="w-full border-collapse text-left font-mono text-[11px]">
              <thead className="sticky top-0" style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
                <tr>
                  {['约束名', '本地列', '引用目标'].map((h) => (
                    <th
                      key={h}
                      className="border-b px-3 py-1.5 font-sans text-[10.5px] font-semibold"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {detail.foreignKeys.map((fk) => (
                  <tr
                    key={`${fk.name}-${fk.column}`}
                    className="border-b last:border-b-0"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <td className="px-3 py-1.5" style={{ color: 'var(--mo-fg-primary)' }}>
                      {fk.name}
                    </td>
                    <td className="px-3 py-1.5" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {fk.column}
                    </td>
                    <td className="px-3 py-1.5">
                      {onJumpToTable ? (
                        <button
                          type="button"
                          onClick={() => onJumpToTable(fk.refTable)}
                          className="cursor-pointer text-blue-500 hover:underline"
                        >
                          {fk.refTable}.{fk.refColumn}
                        </button>
                      ) : (
                        <span>
                          {fk.refTable}.{fk.refColumn}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {subTab === 'ddl' && (
          detail.ddl ? (
            <div className="relative p-3">
              <button
                type="button"
                onClick={handleCopyDdl}
                className="mo-hover absolute top-4 right-4 inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[10.5px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <Copy className="h-3 w-3" />
                {copiedDdl ? '已复制' : '复制 DDL'}
              </button>
              <pre
                className="overflow-auto rounded-lg border p-3 pr-24 font-mono text-[11px] leading-relaxed"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {detail.ddl}
              </pre>
            </div>
          ) : (
            <div className="px-4 py-8 text-center" style={{ color: 'var(--mo-fg-muted)' }}>
              当前数据源类型未提供 DDL 导出。
            </div>
          )
        )}
      </div>
    </div>
  );
}
