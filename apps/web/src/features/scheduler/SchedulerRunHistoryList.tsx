import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  XCircle,
  Zap,
} from 'lucide-react';
import { copyTextToClipboard } from '../../lib/clipboard';
import { useI18n } from '../../i18n';
import { formatDurationLabel, formatRunClock } from './schedulerCronHumanizer';

export interface ScheduleRunItem {
  id: string;
  scheduleId: string;
  fireSource: string;
  status: string;
  phase: string;
  outputSummary: string | null;
  startedAt: number;
  finishedAt: number | null;
  durationMs?: number;
}

export interface SchedulerRunHistoryListProps {
  runs: ScheduleRunItem[];
  onOpenSession?: (sessionId: string) => void;
  onRunNow?: () => void;
  runningNow?: boolean;
}

export function SchedulerRunHistoryList({
  runs,
  onOpenSession,
  onRunNow,
  runningNow = false,
}: SchedulerRunHistoryListProps) {
  const { t, locale } = useI18n();
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopy = (id: string, text: string) => {
    void copyTextToClipboard(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  const renderStatusBadge = (status: string) => {
    const s = status.toLowerCase();
    if (s === 'succeeded' || s === 'completed' || s === 'success') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3 shrink-0" />
          <span>{t('scheduler.status.succeeded')}</span>
        </span>
      );
    }
    if (s === 'failed' || s === 'error') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[10.5px] font-medium text-red-700 dark:text-red-300">
          <XCircle className="h-3 w-3 shrink-0" />
          <span>{t('scheduler.status.failed')}</span>
        </span>
      );
    }
    if (s === 'skipped_precheck' || s === 'hibernated' || s === 'deferred') {
      return (
        <span
          className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium"
          style={{
            backgroundColor: 'var(--mo-warning-bg)',
            borderColor: 'var(--mo-warning-border)',
            color: 'var(--mo-warning-fg)',
          }}
        >
          <Clock className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-warning-icon)' }} />
          <span>{t('scheduler.status.skipped')}</span>
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
        style={{
          backgroundColor: 'var(--mo-pill-bg)',
          color: 'var(--mo-fg-secondary)',
        }}
      >
        <span>{status}</span>
      </span>
    );
  };

  const renderSourceLabel = (fireSource: string) => {
    const src = fireSource.toLowerCase();
    if (src === 'cron') return t('scheduler.source.cron');
    if (src === 'manual') return t('scheduler.source.manual');
    if (src === 'webhook') return t('scheduler.source.webhook');
    return fireSource;
  };

  return (
    <div className="space-y-2.5" data-testid="scheduler-run-history">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
          {t('scheduler.runHistory', { count: runs.length })}
        </h3>
      </div>

      {runs.length === 0 ? (
        <div
          className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-8 text-center text-xs"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
        >
          <span>{t('scheduler.noRuns')}</span>
          {onRunNow && (
            <button
              type="button"
              disabled={runningNow}
              onClick={onRunNow}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-50"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {runningNow ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
              <span>{t('scheduler.tryRunOnce')}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {runs.map((r) => {
            const sessMatch = /^\[session:([^\]]+)\]\s*/.exec(r.outputSummary ?? '');
            const runSessionId = sessMatch?.[1] ?? null;
            const cleanSummary = sessMatch
              ? (r.outputSummary ?? '').slice(sessMatch[0].length)
              : r.outputSummary ?? '';
            const lineCount = cleanSummary ? cleanSummary.split('\n').length : 0;
            const isLong = lineCount > 5 || cleanSummary.length > 320;
            const expanded = Boolean(expandedIds[r.id]);
            const durationText = formatDurationLabel(
              r.durationMs ?? (r.finishedAt && r.startedAt ? r.finishedAt - r.startedAt : undefined),
            );
            const clockText = formatRunClock(r.startedAt, locale);

            return (
              <div
                key={r.id}
                data-testid="scheduler-run-card"
                className="space-y-2 rounded-xl border p-3.5 text-xs"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {renderStatusBadge(r.status)}
                    <span
                      className="rounded-full px-2 py-0.5 text-[10.5px]"
                      style={{
                        backgroundColor: 'var(--mo-pill-bg)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      {renderSourceLabel(r.fireSource)}
                    </span>
                    {clockText && (
                      <span
                        className="font-mono text-[10.5px]"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        {clockText}
                      </span>
                    )}
                    {durationText && (
                      <span
                        className="rounded px-1.5 py-px font-mono text-[10px]"
                        style={{
                          backgroundColor: 'var(--mo-bg-canvas)',
                          color: 'var(--mo-fg-muted)',
                        }}
                      >
                        {durationText}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {cleanSummary && (
                      <button
                        type="button"
                        onClick={() => handleCopy(r.id, cleanSummary)}
                        className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px]"
                        style={{ color: 'var(--mo-fg-muted)' }}
                        title={t('chat.copy')}
                      >
                        {copiedId === r.id ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    )}
                    {runSessionId && onOpenSession && (
                      <button
                        type="button"
                        onClick={() => onOpenSession(runSessionId)}
                        className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-accent-primary)',
                        }}
                      >
                        <span>{t('scheduler.openSession')}</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                </div>

                {cleanSummary && (
                  <div className="space-y-1">
                    <pre
                      className={`whitespace-pre-wrap break-words rounded-lg border px-2.5 py-2 font-mono text-[11px] leading-relaxed ${
                        isLong && !expanded ? 'line-clamp-5 overflow-hidden' : ''
                      }`}
                      style={{
                        backgroundColor: 'var(--mo-bg-canvas)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {cleanSummary}
                    </pre>
                    {isLong && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(r.id)}
                        className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                        style={{ color: 'var(--mo-fg-secondary)' }}
                      >
                        {expanded ? (
                          <>
                            <ChevronUp className="h-3 w-3" />
                            <span>{t('scheduler.collapseOutput')}</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3 w-3" />
                            <span>{t('scheduler.expandOutput')}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
