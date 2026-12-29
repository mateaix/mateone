import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Info,
  Sparkles,
} from 'lucide-react';
import type { DbInspectionReport } from './dbApi';
import { DbEngineIcon } from './icons/dbIcons';

export function DbInspectionReportPanel({
  report,
  scoreDelta,
  onAskAiToFix,
  onRunSqlInConsole,
}: {
  report: DbInspectionReport;
  scoreDelta?: number | null;
  onAskAiToFix?: (prompt: string) => void;
  onRunSqlInConsole?: (sql: string, connectionId?: string) => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const scoreColor =
    report.healthScore >= 85
      ? '#10b981'
      : report.healthScore >= 65
        ? '#f59e0b'
        : '#ef4444';

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1200);
  };

  const downloadMarkdown = () => {
    const md = report.markdown || `# ${report.name ?? report.connectionId}\n\n${report.summary}`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `db-inspection-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      data-testid="db-inspection-report"
      className="space-y-3 rounded-xl border p-4 text-xs"
      style={{
        borderColor: 'var(--mo-border-default)',
        backgroundColor: 'var(--mo-bg-surface)',
      }}
    >
      {/* Header & Score */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <DbEngineIcon engine={report.engine} size={28} />
          <div>
            <div className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {report.variant} {report.version}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {report.summary}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="flex items-baseline justify-end gap-1.5">
              <span className="text-2xl leading-none font-bold" style={{ color: scoreColor }}>
                {report.healthScore}
              </span>
              {scoreDelta !== undefined && scoreDelta !== null && scoreDelta !== 0 && (
                <span
                  className="rounded px-1 py-0.5 font-mono text-[10px] font-semibold"
                  style={{
                    color: scoreDelta > 0 ? '#10b981' : '#ef4444',
                    backgroundColor: scoreDelta > 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
                  }}
                >
                  {scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              评级 {report.grade}
              {report.elapsedMs !== undefined ? ` · ${report.elapsedMs}ms` : ''}
            </div>
          </div>
        </div>
      </div>

      {/* Action Strip */}
      <div className="flex flex-wrap items-center gap-1.5">
        {report.markdown && (
          <>
            <button
              type="button"
              onClick={() => copyText('md', report.markdown ?? '')}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] hover:opacity-85"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <Copy className="h-3 w-3" />
              {copiedKey === 'md' ? '已复制 MD' : '复制报告'}
            </button>
            <button
              type="button"
              onClick={downloadMarkdown}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] hover:opacity-85"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <Download className="h-3 w-3" />
              导出 MD
            </button>
          </>
        )}
        {onAskAiToFix && (
          <button
            type="button"
            onClick={() =>
              onAskAiToFix(
                `请基于以下真实数据库巡检报告，给出分步整改方案与风险评估：\n\n${report.markdown || report.summary}`,
              )
            }
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            <Sparkles className="h-3 w-3" />
            交给 AI 定位修复
          </button>
        )}
      </div>

      {/* Metrics Grid */}
      {Object.keys(report.metrics).length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {Object.entries(report.metrics).map(([k, v]) => (
            <div
              key={k}
              className="rounded-lg border p-2"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
            >
              <div className="truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {k}
              </div>
              <div
                className="truncate font-mono text-xs font-semibold"
                style={{ color: 'var(--mo-fg-primary)' }}
                title={String(v ?? '')}
              >
                {String(v ?? '—')}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Executed Low-Level Checks Strip */}
      {report.checks && report.checks.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="db-inspection-checks-strip">
          {report.checks.map((ck, idx) => {
            const isOk = ck.status === 'ok';
            const isFail = ck.status === 'fail';
            return (
              <span
                key={`${ck.name}-${idx}`}
                title={ck.detail}
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px]"
                style={{
                  borderColor: isFail
                    ? 'rgba(239,68,68,0.4)'
                    : isOk
                      ? 'rgba(16,185,129,0.35)'
                      : 'rgba(245,158,11,0.4)',
                  backgroundColor: isFail
                    ? 'rgba(239,68,68,0.08)'
                    : isOk
                      ? 'rgba(16,185,129,0.08)'
                      : 'rgba(245,158,11,0.08)',
                  color: isFail ? '#ef4444' : isOk ? '#10b981' : '#d97706',
                }}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {ck.name}
              </span>
            );
          })}
        </div>
      )}

      {/* Findings */}
      <div className="space-y-2">
        <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
          风险与优化建议（{report.findings.length}）
        </div>
        {report.findings.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            所有已执行检查项均通过，未发现异常风险。
          </div>
        ) : (
          report.findings.map((f, idx) => {
            const sevColor =
              f.severity === 'P0'
                ? 'border-red-500/40 bg-red-500/8'
                : f.severity === 'P1'
                  ? 'border-amber-500/40 bg-amber-500/8'
                  : 'border-blue-500/30 bg-blue-500/6';
            const Icon =
              f.severity === 'P0'
                ? AlertCircle
                : f.severity === 'P1'
                  ? AlertTriangle
                  : Info;
            return (
              <div key={idx} className={`space-y-1.5 rounded-lg border p-2.5 ${sevColor}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="rounded bg-black/10 px-1 py-0.5 font-mono text-[9.5px] dark:bg-white/15">
                      {f.severity}
                    </span>
                    <span>{f.title}</span>
                  </div>
                  <span className="text-[10px] opacity-70">{f.category}</span>
                </div>
                <p className="text-[11.5px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {f.detail}
                </p>
                {f.evidence && (
                  <div className="truncate font-mono text-[10.5px] opacity-80" title={f.evidence}>
                    证据：{f.evidence}
                  </div>
                )}
                {f.suggestedSql && (
                  <div className="relative">
                    <pre
                      className="overflow-x-auto rounded-md border p-2 pr-28 font-mono text-[10.5px]"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-canvas)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {f.suggestedSql}
                    </pre>
                    <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                      {onRunSqlInConsole && (
                        <button
                          type="button"
                          onClick={() => onRunSqlInConsole(f.suggestedSql ?? '', report.connectionId)}
                          className="inline-flex cursor-pointer items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] hover:opacity-85"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-bg-surface)',
                            color: 'var(--mo-accent-primary)',
                          }}
                        >
                          <ExternalLink className="h-2.5 w-2.5" />
                          控制台运行
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => copyText(`sql-${idx}`, f.suggestedSql ?? '')}
                        className="cursor-pointer rounded border px-1.5 py-0.5 text-[10px]"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-bg-surface)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        {copiedKey === `sql-${idx}` ? '已复制' : '复制'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Skipped / degraded checks */}
      {report.skippedChecks.length > 0 && (
        <details className="text-[11px]">
          <summary className="cursor-pointer font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            已降级/跳过的检查项（{report.skippedChecks.length}）
          </summary>
          <ul className="mt-1 space-y-1 pl-3" style={{ color: 'var(--mo-fg-secondary)' }}>
            {report.skippedChecks.map((s, i) => (
              <li key={i}>
                <span className="font-mono font-semibold">{s.check}</span>：{s.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
