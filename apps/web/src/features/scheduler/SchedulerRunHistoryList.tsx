import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RotateCw,
  Search,
  SkipForward,
  Square,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import { copyTextToClipboard } from '../../lib/clipboard';
import { useI18n } from '../../i18n';
import { UiSegmentedControl } from '../../components/ui';
import { useStopPending } from '../workspace/pendingStopTracker';
import { formatDurationLabel, formatRunClock } from './schedulerCronHumanizer';
import {
  filterRunsByStatus,
  foldConsecutiveSkippedRuns,
  isActionableRunStatus,
  isFailureRunStatus,
  isRunUnread,
  isSkippedRunStatus,
  type RunHistoryFilter,
} from './schedulerRunHelpers';

export interface ScheduleRunItem {
  id: string;
  scheduleId: string;
  scheduleName?: string | null;
  executionMode?: string | null;
  agentKind?: string | null;
  fireSource: string;
  status: string;
  phase: string;
  outputSummary: string | null;
  sessionId?: string | null;
  startedAt: number;
  finishedAt: number | null;
  durationMs?: number;
}

export interface SchedulerRunHistoryListProps {
  runs: ScheduleRunItem[];
  showScheduleContext?: boolean;
  liveScheduleIds?: ReadonlySet<string>;
  readRunIds?: ReadonlySet<string>;
  onMarkRunRead?: (runId: string) => void;
  onMarkAllRead?: () => void;
  onJumpToSchedule?: (scheduleId: string) => void;
  onOpenSession?: (sessionId: string) => void;
  onRunNow?: (scheduleId?: string) => void;
  onAbortRun?: (runId: string) => void | Promise<void>;
  onDeleteRun?: (runId: string) => void | Promise<void>;
  runningNow?: boolean;
}

const SPARKBAR_LIMIT = 10;

function SchedulerRunAbortButton({
  runId,
  isRunning,
  onAbortRun,
}: {
  runId: string;
  isRunning: boolean;
  onAbortRun: (runId: string) => void | Promise<void>;
}) {
  const { t } = useI18n();
  const stopping = useStopPending(`sched-run:${runId}`, isRunning);
  return (
    <button
      type="button"
      data-testid="scheduler-run-abort-btn"
      disabled={stopping}
      onClick={(e) => {
        e.stopPropagation();
        void onAbortRun(runId);
      }}
      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-0.5 text-[10.5px] font-medium text-red-600 hover:bg-red-500/20 disabled:cursor-wait disabled:opacity-65 dark:text-red-300"
      title={t('scheduler.history.abortRun')}
    >
      {stopping ? (
        <>
          <Loader2 className="h-2.5 w-2.5 animate-spin" />
          <span>{t('common.stopping')}</span>
        </>
      ) : (
        <>
          <Square className="h-2.5 w-2.5 fill-current" />
          <span>{t('scheduler.history.abortRun')}</span>
        </>
      )}
    </button>
  );
}

export function SchedulerRunHistoryList({
  runs,
  showScheduleContext = false,
  liveScheduleIds,
  readRunIds,
  onMarkRunRead,
  onMarkAllRead,
  onJumpToSchedule,
  onOpenSession,
  onRunNow,
  onAbortRun,
  onDeleteRun,
  runningNow = false,
}: SchedulerRunHistoryListProps) {
  const { t, locale } = useI18n();
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [expandedSkippedKeys, setExpandedSkippedKeys] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [runFilter, setRunFilter] = useState<RunHistoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sparkHoverTip, setSparkHoverTip] = useState('');
  const [highlightedRunId, setHighlightedRunId] = useState<string | null>(null);
  const [liveTickMs, setLiveTickMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const hasRunning = useMemo(
    () => runs.some((r) => r.status.toLowerCase() === 'running'),
    [runs],
  );

  useEffect(() => {
    if (!hasRunning) return;
    setLiveTickMs(Date.now());
    const id = window.setInterval(() => setLiveTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasRunning]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const scopedRuns = useMemo(() => {
    if (!showScheduleContext) return runs;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return runs;
    return runs.filter((r) => {
      const name = (r.scheduleName ?? r.scheduleId).toLowerCase();
      const summary = (r.outputSummary ?? '').toLowerCase();
      const source = r.fireSource.toLowerCase();
      return name.includes(q) || summary.includes(q) || source.includes(q);
    });
  }, [runs, searchQuery, showScheduleContext]);

  const actionableCount = useMemo(
    () => scopedRuns.filter((r) => isActionableRunStatus(r.status)).length,
    [scopedRuns],
  );
  const failedCount = useMemo(
    () => scopedRuns.filter((r) => isFailureRunStatus(r.status)).length,
    [scopedRuns],
  );
  const unreadCount = useMemo(() => {
    if (!readRunIds) return 0;
    return runs.filter((r) => isRunUnread(r, readRunIds)).length;
  }, [readRunIds, runs]);

  const filteredRuns = useMemo(
    () => filterRunsByStatus(scopedRuns, runFilter),
    [runFilter, scopedRuns],
  );

  const displayEntries = useMemo(() => {
    if (runFilter !== 'all') {
      return filteredRuns.map((run) => ({ kind: 'run' as const, key: run.id, run }));
    }
    return foldConsecutiveSkippedRuns(filteredRuns);
  }, [filteredRuns, runFilter]);

  const sparkRuns = useMemo(
    () => scopedRuns.slice(0, SPARKBAR_LIMIT).reverse(),
    [scopedRuns],
  );

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleSkippedGroup = (key: string) => {
    setExpandedSkippedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCopy = (id: string, text: string) => {
    void copyTextToClipboard(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  const jumpToRun = (runId: string) => {
    setRunFilter('all');
    const allEntries = foldConsecutiveSkippedRuns(scopedRuns);
    for (const entry of allEntries) {
      if (entry.kind === 'skipped-group' && entry.runs.some((r) => r.id === runId)) {
        setExpandedSkippedKeys((prev) => ({ ...prev, [entry.key]: true }));
      }
    }
    setHighlightedRunId(runId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => setHighlightedRunId(null), 2000);
    window.requestAnimationFrame(() => {
      const target = containerRef.current?.querySelector(`[data-run-id="${CSS.escape(runId)}"]`);
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  };

  const renderStatusLabel = (status: string) => {
    const s = status.toLowerCase();
    if (s === 'running') return t('scheduler.status.running');
    if (s === 'succeeded' || s === 'completed' || s === 'success') return t('scheduler.status.succeeded');
    if (s === 'aborted' || s === 'interrupted') return t('scheduler.status.aborted');
    if (isFailureRunStatus(s)) return t('scheduler.status.failed');
    if (s === 'skipped_idle') return t('scheduler.status.skippedIdle');
    if (isSkippedRunStatus(s)) return t('scheduler.status.skipped');
    return status;
  };

  const renderStatusBadge = (status: string) => {
    const s = status.toLowerCase();
    if (s === 'running') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10.5px] font-medium text-sky-700 dark:text-sky-300">
          <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
          <span>{t('scheduler.status.running')}</span>
        </span>
      );
    }
    if (s === 'succeeded' || s === 'completed' || s === 'success') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3 shrink-0" />
          <span>{t('scheduler.status.succeeded')}</span>
        </span>
      );
    }
    if (s === 'aborted' || s === 'interrupted') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-300">
          <Square className="h-2.5 w-2.5 shrink-0" />
          <span>{t('scheduler.status.aborted')}</span>
        </span>
      );
    }
    if (isFailureRunStatus(s)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[10.5px] font-medium text-red-700 dark:text-red-300">
          <XCircle className="h-3 w-3 shrink-0" />
          <span>{t('scheduler.status.failed')}</span>
        </span>
      );
    }
    if (isSkippedRunStatus(s)) {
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
          <span>{s === 'skipped_idle' ? t('scheduler.status.skippedIdle') : t('scheduler.status.skipped')}</span>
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

  const renderRunCard = (r: ScheduleRunItem) => {
    const isRunning = r.status.toLowerCase() === 'running';
    const sessMatch = /^\[session:([^\]]+)\]\s*/.exec(r.outputSummary ?? '');
    const runSessionId = r.sessionId || sessMatch?.[1] || null;
    const cleanSummary = sessMatch
      ? (r.outputSummary ?? '').slice(sessMatch[0].length)
      : r.outputSummary ?? '';
    const lineCount = cleanSummary ? cleanSummary.split('\n').length : 0;
    const isLong = lineCount > 5 || cleanSummary.length > 320;
    const expanded = Boolean(expandedIds[r.id]);
    const durationText = isRunning
      ? formatDurationLabel(Math.max(1000, liveTickMs - r.startedAt))
      : formatDurationLabel(
          r.durationMs ?? (r.finishedAt && r.startedAt ? r.finishedAt - r.startedAt : undefined),
        );
    const clockText = formatRunClock(r.startedAt, locale);
    const unread = readRunIds ? isRunUnread(r, readRunIds) : false;
    const isHighlighted = highlightedRunId === r.id;
    const isLive = !liveScheduleIds || liveScheduleIds.has(r.scheduleId);
    const taskLabel = r.scheduleName || r.scheduleId;

    return (
      <div
        key={r.id}
        data-run-id={r.id}
        data-testid="scheduler-run-card"
        onClick={() => {
          if (unread && onMarkRunRead) onMarkRunRead(r.id);
        }}
        className={`space-y-2 rounded-xl border p-3.5 text-xs transition-all ${
          unread ? 'cursor-pointer' : ''
        } ${isHighlighted ? 'ring-2 ring-emerald-500/50' : ''}`}
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: isHighlighted ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {unread && (
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isFailureRunStatus(r.status) ? 'bg-red-500' : 'bg-emerald-500'
                }`}
                title={t('scheduler.history.unreadBadge')}
              />
            )}
            {showScheduleContext && (
              <span className="inline-flex items-center gap-1.5">
                {isLive && onJumpToSchedule ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onJumpToSchedule(r.scheduleId);
                    }}
                    className="mo-hover inline-flex max-w-[220px] cursor-pointer items-center truncate rounded-full border px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-composer-bg)',
                      color: 'var(--mo-fg-primary)',
                    }}
                    title={taskLabel}
                  >
                    <span className="truncate">{taskLabel}</span>
                  </button>
                ) : (
                  <span
                    className="inline-flex max-w-[220px] items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                    title={taskLabel}
                  >
                    <span className="truncate">{taskLabel}</span>
                  </span>
                )}
                {!isLive && (
                  <span
                    data-testid="scheduler-run-deleted-badge"
                    className="rounded-full px-1.5 py-px text-[9.5px] font-medium"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: 'var(--mo-fg-muted)',
                    }}
                  >
                    {t('scheduler.history.deletedBadge')}
                  </span>
                )}
              </span>
            )}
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
            {showScheduleContext && r.executionMode && (
              <span
                className="rounded px-1.5 py-px font-mono text-[10px]"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  color: 'var(--mo-fg-muted)',
                }}
              >
                {r.executionMode === 'script'
                  ? t('scheduler.modeScriptShort')
                  : r.agentKind || t('scheduler.modeAgentShort')}
              </span>
            )}
            {clockText && (
              <span className="font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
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

          <div className="flex items-center gap-1">
            {cleanSummary && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCopy(r.id, cleanSummary);
                }}
                className="mo-hover inline-flex cursor-pointer items-center justify-center rounded-md p-1 text-[10.5px]"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('chat.copy')}
                aria-label={t('chat.copy')}
              >
                {copiedId === r.id ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            {onRunNow && isLive && (
              <button
                type="button"
                disabled={runningNow}
                onClick={(e) => {
                  e.stopPropagation();
                  onRunNow(r.scheduleId);
                }}
                className="mo-hover inline-flex cursor-pointer items-center justify-center rounded-md p-1 disabled:opacity-50"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('scheduler.history.rerun')}
                aria-label={t('scheduler.history.rerun')}
              >
                <RotateCw className={`h-3.5 w-3.5 ${runningNow ? 'animate-spin' : ''}`} />
              </button>
            )}
            {runSessionId && onOpenSession && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSession(runSessionId);
                }}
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
            {isRunning && onAbortRun && (
              <SchedulerRunAbortButton
                runId={r.id}
                isRunning={isRunning}
                onAbortRun={onAbortRun}
              />
            )}
            {onDeleteRun && !isRunning && (
              <button
                type="button"
                data-testid="scheduler-run-delete-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  void onDeleteRun(r.id);
                }}
                className="inline-flex cursor-pointer items-center justify-center rounded-md p-1 text-red-500/80 hover:bg-red-500/10 hover:text-red-500"
                title={t('scheduler.history.deleteRun')}
                aria-label={t('scheduler.history.deleteRun')}
              >
                <Trash2 className="h-3.5 w-3.5" />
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
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(r.id);
                }}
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
  };

  return (
    <div ref={containerRef} className="space-y-3" data-testid="scheduler-run-history">
      {/* Header row with sparkbar & mark-all-read */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h3 className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('scheduler.runHistory', { count: scopedRuns.length })}
          </h3>

          {sparkRuns.length > 0 && (
            <div
              className="flex items-center gap-[3px]"
              role="group"
              data-testid="scheduler-run-sparkbar"
              aria-label={t('scheduler.history.sparkbarAria')}
            >
              {sparkRuns.map((run) => {
                const dur = formatDurationLabel(
                  run.durationMs ?? (run.finishedAt && run.startedAt ? run.finishedAt - run.startedAt : undefined),
                );
                const tip = [
                  formatRunClock(run.startedAt, locale),
                  renderStatusLabel(run.status),
                  dur,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const barCls = isFailureRunStatus(run.status)
                  ? 'bg-red-500'
                  : isSkippedRunStatus(run.status)
                    ? 'bg-amber-400'
                    : 'bg-emerald-500';
                return (
                  <button
                    key={run.id}
                    type="button"
                    title={tip}
                    aria-label={tip}
                    onMouseEnter={() => setSparkHoverTip(tip)}
                    onMouseLeave={() => setSparkHoverTip('')}
                    onFocus={() => setSparkHoverTip(tip)}
                    onBlur={() => setSparkHoverTip('')}
                    onClick={() => jumpToRun(run.id)}
                    className={`h-3.5 w-[6px] cursor-pointer rounded-full transition-opacity hover:opacity-75 ${barCls}`}
                  />
                );
              })}
              {sparkHoverTip && (
                <span className="ml-1.5 truncate font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {sparkHoverTip}
                </span>
              )}
            </div>
          )}
        </div>

        {onMarkAllRead && unreadCount > 0 && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <CheckCheck className="h-3 w-3" />
            <span>{t('scheduler.history.markAllRead', { count: unreadCount })}</span>
          </button>
        )}
      </div>

      {/* Filter bar + optional global search */}
      {(runs.length > 0 || showScheduleContext) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <UiSegmentedControl
            value={runFilter}
            onChange={setRunFilter}
            options={[
              {
                id: 'all',
                label: t('scheduler.history.filterAll'),
                count: scopedRuns.length,
                testId: 'scheduler-run-filter-all',
              },
              {
                id: 'actionable',
                label: t('scheduler.history.filterActionable'),
                count: actionableCount,
                testId: 'scheduler-run-filter-actionable',
              },
              {
                id: 'failed',
                label: t('scheduler.history.filterFailed'),
                count: failedCount,
                testId: 'scheduler-run-filter-failed',
              },
            ]}
          />

          {showScheduleContext && (
            <div
              className="flex h-8 w-full items-center gap-2 rounded-full border px-3 sm:w-64"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('scheduler.history.searchPlaceholder')}
                className="w-full min-w-0 bg-transparent text-xs outline-none"
              />
            </div>
          )}
        </div>
      )}

      {scopedRuns.length === 0 ? (
        <div
          className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-8 text-center text-xs"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
        >
          <span>{showScheduleContext && searchQuery ? t('scheduler.noMatches') : t('scheduler.noRuns')}</span>
          {!showScheduleContext && onRunNow && (
            <button
              type="button"
              disabled={runningNow}
              onClick={() => onRunNow()}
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
      ) : displayEntries.length === 0 ? (
        <div
          className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center text-xs"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
        >
          <span>{t('scheduler.history.filterEmpty')}</span>
          <button
            type="button"
            onClick={() => setRunFilter('all')}
            className="mo-hover cursor-pointer rounded-full border px-3 py-1 text-[11px] font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('scheduler.history.showAll')}
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {displayEntries.map((entry) => {
            if (entry.kind === 'run') return renderRunCard(entry.run);

            const isExpanded = Boolean(expandedSkippedKeys[entry.key]);
            const oldest = entry.runs[entry.runs.length - 1];
            const newest = entry.runs[0];
            return (
              <div key={entry.key} className="space-y-2" data-testid="scheduler-skipped-group">
                <button
                  type="button"
                  onClick={() => toggleSkippedGroup(entry.key)}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed px-3.5 py-2 text-left text-xs"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <SkipForward className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                    <span className="truncate">
                      {t('scheduler.history.skippedGroupSummary', {
                        count: entry.runs.length,
                        start: formatRunClock(oldest.startedAt, locale),
                        end: formatRunClock(newest.startedAt, locale),
                      })}
                    </span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    <span>
                      {isExpanded
                        ? t('scheduler.history.collapseSkipped')
                        : t('scheduler.history.expandSkipped')}
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                    />
                  </span>
                </button>
                {isExpanded && (
                  <div className="ml-3 space-y-2 border-l pl-3" style={{ borderColor: 'var(--mo-border-default)' }}>
                    {entry.runs.map((r) => renderRunCard(r))}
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
