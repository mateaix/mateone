import { Activity, Cpu, RefreshCw, Square, Trash2 } from 'lucide-react';
import type { RuntimeResourceSnapshot } from '../../lib/engineeringApi';
import {
  formatCompactTokens,
  formatUsdCost,
  type SessionTelemetrySummary,
} from './sessionTelemetry';
import { UsageActivityHeatmap } from './UsageActivityHeatmap';

export interface ResourceMonitorPanelProps {
  t: (key: string) => string;
  telemetry: SessionTelemetrySummary;
  snapshot: RuntimeResourceSnapshot | null;
  loading: boolean;
  error: string | null;
  evictNotice: string | null;
  onRefresh: () => void;
  onEvictPools: () => void;
  onStopTurn: (turnId: string) => void;
}

export function ResourceMonitorPanel({
  t,
  telemetry,
  snapshot,
  loading,
  error,
  evictNotice,
  onRefresh,
  onEvictPools,
  onStopTurn,
}: ResourceMonitorPanelProps) {
  const totalWarm =
    (snapshot?.acpPool.idleProcesses ?? 0) + (snapshot?.codexPool.idleProcesses ?? 0);
  const childProcesses = snapshot?.processes.filter((p) => p.role !== 'daemon') ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto text-xs">
      <div
        className="rounded-xl border p-2.5"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('eng.telemetry.tokens')}
          </span>
          <span className="font-mono" style={{ color: 'var(--mo-fg-secondary)' }}>
            {formatCompactTokens(telemetry.totalTokens)} ({formatCompactTokens(telemetry.inputTokens)} in /{' '}
            {formatCompactTokens(telemetry.outputTokens)} out)
          </span>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
          <div>
            <div style={{ color: 'var(--mo-fg-muted)' }}>{t('eng.telemetry.cost')}</div>
            <div className="font-mono font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {formatUsdCost(telemetry.costUsd)}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--mo-fg-muted)' }}>{t('eng.telemetry.turns')}</div>
            <div className="font-mono font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {telemetry.turnCount}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--mo-fg-muted)' }}>{t('eng.telemetry.context')}</div>
            <div className="font-mono font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {telemetry.contextPct}%
            </div>
          </div>
        </div>

        <div
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
        >
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${Math.min(100, Math.max(telemetry.contextPct, telemetry.totalTokens > 0 ? 2 : 0))}%`,
              backgroundColor: telemetry.contextPct > 80 ? '#f59e0b' : 'var(--mo-fg-secondary)',
            }}
          />
        </div>

        {(() => {
          const bd = telemetry.contextBreakdown;
          const bdSum =
            bd.userTokens +
            bd.assistantTokens +
            bd.thinkingTokens +
            bd.attachmentTokens +
            bd.systemTokens;
          if (bdSum <= 0) return null;
          const segs = [
            { key: 'user', label: t('eng.telemetry.breakdownUser'), value: bd.userTokens, color: '#3b82f6' },
            { key: 'assistant', label: t('eng.telemetry.breakdownAssistant'), value: bd.assistantTokens, color: '#10b981' },
            { key: 'thinking', label: t('eng.telemetry.breakdownThinking'), value: bd.thinkingTokens, color: '#8b5cf6' },
            { key: 'ctx', label: t('eng.telemetry.breakdownContext'), value: bd.attachmentTokens, color: '#f59e0b' },
            { key: 'system', label: t('eng.telemetry.breakdownSystem'), value: bd.systemTokens, color: '#64748b' },
          ].filter((s) => s.value > 0);
          return (
            <div className="mt-2 space-y-1.5" data-testid="context-breakdown-bar">
              <div className="flex h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
                {segs.map((s) => (
                  <div
                    key={s.key}
                    style={{ width: `${Math.max(2, (s.value / bdSum) * 100)}%`, backgroundColor: s.color }}
                    title={`${s.label}: ${formatCompactTokens(s.value)}`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {segs.map((s) => (
                  <span key={s.key} className="inline-flex items-center gap-1 font-mono">
                    <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: s.color }} />
                    <span>{s.label}</span>
                    <span>{formatCompactTokens(s.value)}</span>
                  </span>
                ))}
              </div>
              {telemetry.contextPct >= 80 && (
                <div className="rounded bg-amber-500/10 px-2 py-1 text-[10px] text-amber-500">
                  {t('eng.telemetry.contextHighHint')}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div
          className="rounded-xl border p-2.5"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('eng.monitor.daemon')}
          </div>
          <div className="mt-1 font-mono text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {snapshot ? `${snapshot.daemonMemoryMb.toFixed(1)} MB · ${snapshot.daemonCpuPct.toFixed(1)}%` : '—'}
          </div>
          {snapshot && (
            <div className="mt-0.5 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              PID {snapshot.daemonPid}
            </div>
          )}
        </div>

        <div
          className="rounded-xl border p-2.5"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('eng.monitor.activeTurns')}
          </div>
          <div className="mt-1 font-mono text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {snapshot ? snapshot.inFlightTurns : 0}
          </div>
          <div className="mt-0.5 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            Child RAM {snapshot ? snapshot.totalChildMemoryMb.toFixed(1) : '0.0'} MB
          </div>
        </div>

        <div
          className="rounded-xl border p-2.5"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('eng.monitor.warmPools')}
          </div>
          <div className="mt-1 font-mono text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {totalWarm}
          </div>
          <div className="mt-0.5 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            ACP {snapshot?.acpPool.idleProcesses ?? 0} · Codex {snapshot?.codexPool.idleProcesses ?? 0}
          </div>
        </div>

        <div
          className="rounded-xl border p-2.5"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('eng.monitor.pendingPerms')}
          </div>
          <div
            className="mt-1 font-mono text-xs font-semibold"
            style={{
              color:
                (snapshot?.pendingPermissions ?? 0) > 0 ? '#f59e0b' : 'var(--mo-fg-primary)',
            }}
          >
            {snapshot?.pendingPermissions ?? 0}
          </div>
          <div className="mt-0.5 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
            Evicted {(snapshot?.acpPool.evictedTotal ?? 0) + (snapshot?.codexPool.evictedTotal ?? 0)}
          </div>
        </div>
      </div>

      <UsageActivityHeatmap />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
          <Cpu className="h-3.5 w-3.5" />
          {t('eng.monitor.processes')}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] disabled:opacity-50"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('common.refresh')}</span>
          </button>
          <button
            type="button"
            onClick={onEvictPools}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <Trash2 className="h-3 w-3" />
            <span>{t('eng.monitor.reapPools')}</span>
          </button>
        </div>
      </div>

      {evictNotice && (
        <div
          className="rounded-lg border px-2.5 py-1 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {evictNotice}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-400">
          {error}
        </div>
      )}

      <div
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto rounded-xl border p-2"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        {childProcesses.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 py-6 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            <Activity className="h-4 w-4 opacity-60" />
            <span>{t('eng.monitor.noChildren')}</span>
          </div>
        ) : (
          childProcesses.map((proc) => (
            <div
              key={`${proc.role}-${proc.pid}-${proc.harness}`}
              className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: proc.status === 'running' ? '#22c55e' : '#eab308',
                    }}
                  />
                  <span className="truncate font-mono text-[11px] font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    {proc.harness}
                  </span>
                  <span className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    #{proc.pid}
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {proc.role} · {proc.memoryMb.toFixed(1)} MB · {proc.cpuPct.toFixed(1)}% · {proc.uptimeSecs}s
                </div>
              </div>
              {proc.cancellableTurnId && (
                <button
                  type="button"
                  onClick={() => onStopTurn(proc.cancellableTurnId!)}
                  className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded border px-2 text-[10px] text-red-400"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <Square className="h-2.5 w-2.5" />
                  <span>{t('eng.monitor.stopTurn')}</span>
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
