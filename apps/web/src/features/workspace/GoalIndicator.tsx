import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  History,
  Loader2,
  Pause,
  Play,
  SquarePen,
  Target,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { SessionGoalRecord } from './goalApi';
import {
  GOAL_ATTEMPT_LEDGER_UPDATED_EVENT,
  listGoalTurnHistory,
} from './goalAttemptLedger';
import {
  BUDGET_TOKENS_REASON,
  BUDGET_TURNS_REASON,
  NO_PROGRESS_LIMIT_REASON,
} from './goalProtocol';
import {
  CAPACITY_OVERLOAD_REASON,
  NETWORK_OUTAGE_REASON,
  USAGE_LIMIT_REASON,
  formatGoalRetryTime,
  redactGoalSecretText,
} from './goalRecovery';
import { COMPACTION_STORM_REASON } from './compactionStormGuard';
import { BUDGET_LOWERED_REASON } from './goalEditLifecycle';
import { formatCompactTokens } from './sessionTelemetry';

function formatElapsedCompact(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export interface GoalIndicatorProps {
  goal: SessionGoalRecord | null;
  isStreaming?: boolean;
  hasScheduledTimer?: boolean;
  syncError?: string | null;
  pendingAction?: 'pause' | 'resume' | 'clear' | null;
  onDismissSyncError?: () => void;
  onEdit: () => void;
  onPause: () => void;
  onResume: () => void;
  onClear: () => void;
}

export function GoalIndicator({
  goal,
  isStreaming = false,
  hasScheduledTimer = false,
  syncError = null,
  pendingAction = null,
  onDismissSyncError,
  onEdit,
  onPause,
  onResume,
  onClear,
}: GoalIndicatorProps) {
  const { t } = useI18n();
  const isWaiting = goal?.status === 'active' && goal.waitingSince != null;
  const isDormant =
    goal?.status === 'active' && !isWaiting && !isStreaming && !hasScheduledTimer;
  const isRunning = goal?.status === 'active' && !isWaiting && !isDormant;
  const isComplete = goal?.status === 'complete';
  const isAttention =
    goal?.status === 'blocked' ||
    goal?.status === 'budgetLimited' ||
    goal?.status === 'usageLimited';

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const isBackoff = goal?.status === 'usageLimited' && goal.usageResetAt != null;
  useEffect(() => {
    if (!isRunning && !isBackoff) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isRunning, isBackoff]);

  useEffect(() => {
    const bump = () => setHistoryTick((n) => n + 1);
    window.addEventListener(GOAL_ATTEMPT_LEDGER_UPDATED_EVENT, bump);
    return () => window.removeEventListener(GOAL_ATTEMPT_LEDGER_UPDATED_EVENT, bump);
  }, []);

  if (!goal) return null;

  void historyTick;
  const turnHistory = historyExpanded ? listGoalTurnHistory(goal.id) : [];

  const isCapacityBackoff =
    goal.status === 'usageLimited' && goal.lastReason === CAPACITY_OVERLOAD_REASON;
  const isNetworkWaiting =
    goal.status === 'usageLimited' && goal.lastReason === NETWORK_OUTAGE_REASON;

  const statusLabel = isWaiting
    ? t('goal.status.waiting')
    : isDormant
      ? t('goal.status.dormant')
      : isCapacityBackoff
        ? t('goal.status.capacityLimited')
        : isNetworkWaiting
          ? t('goal.status.networkWaiting')
          : t(`goal.status.${goal.status}`);

  const elapsedMs = isWaiting
    ? Math.max(0, (goal.waitingSince ?? goal.startedAt) - goal.startedAt)
    : isComplete
      ? Math.max(0, goal.updatedAt - goal.startedAt)
      : isRunning
        ? Math.max(0, nowMs - goal.startedAt)
        : 0;

  const accentColor = isComplete
    ? '#16a34a'
    : isAttention
      ? '#dc2626'
      : isWaiting
        ? '#d97706'
        : 'var(--mo-accent-primary)';

  const borderColor = isComplete
    ? 'rgba(22,163,74,0.35)'
    : isAttention
      ? 'rgba(220,38,38,0.35)'
      : 'var(--mo-border-default)';

  const bgColor = isComplete
    ? 'rgba(22,163,74,0.08)'
    : isAttention
      ? 'rgba(220,38,38,0.06)'
      : 'var(--mo-bg-elevated)';

  const formatReason = (reason: string | null): string => {
    if (!reason) return '';
    if (reason === NO_PROGRESS_LIMIT_REASON) return t('goal.reason.noProgressLimit');
    if (reason === BUDGET_TURNS_REASON) return t('goal.reason.maxTurns');
    if (reason === BUDGET_TOKENS_REASON) return t('goal.reason.budgetTokens');
    if (reason === USAGE_LIMIT_REASON) return t('goal.reason.usageLimit');
    if (reason === CAPACITY_OVERLOAD_REASON) return t('goal.reason.capacityOverload');
    if (reason === NETWORK_OUTAGE_REASON) return t('goal.reason.networkOutage');
    if (reason === COMPACTION_STORM_REASON) return t('goal.reason.compactionStorm');
    if (reason === BUDGET_LOWERED_REASON) return t('goal.reason.budgetLowered');
    return redactGoalSecretText(reason);
  };

  const nearNoProgressLimit =
    goal.status === 'active' &&
    !isWaiting &&
    goal.noProgressLimit != null &&
    goal.noProgressLimit > 1 &&
    goal.noProgressStreak >= goal.noProgressLimit - 1;

  const detailReason = formatReason(goal.lastReason);
  const retryText =
    goal.status === 'usageLimited' ? formatGoalRetryTime(goal.usageResetAt, nowMs) : '';
  const canResume =
    goal.status === 'paused' ||
    goal.status === 'blocked' ||
    goal.status === 'budgetLimited' ||
    goal.status === 'usageLimited' ||
    isWaiting ||
    isDormant;

  return (
    <div data-testid="goal-indicator" className="mb-1.5 space-y-1">
      <div
        className="flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs"
        style={{
          backgroundColor: bgColor,
          borderColor,
        }}
      >
        {isComplete ? (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
        ) : isAttention ? (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
        ) : (
          <Target className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
        )}

        <span className="shrink-0 font-medium" style={{ color: accentColor }}>
          {statusLabel}
        </span>

        {retryText && (
          <span
            data-testid="goal-indicator-retry-at"
            className="shrink-0 font-mono text-[11px]"
            style={{ color: accentColor }}
          >
            {t('goal.retryAt', { time: retryText })}
          </span>
        )}

        <span
          className="min-w-0 flex-1 truncate"
          style={{ color: 'var(--mo-fg-primary)' }}
          title={goal.objective}
        >
          {goal.objective}
        </span>

        <span
          className="shrink-0 font-mono text-[11px] tabular-nums"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          {goal.maxTurns != null
            ? t('goal.turnsWithMax', { used: goal.turnsUsed, max: goal.maxTurns })
            : t('goal.turns', { used: goal.turnsUsed })}
        </span>

        {nearNoProgressLimit && (
          <span
            data-testid="goal-indicator-no-progress-warn"
            className="hidden shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium sm:inline"
            style={{
              backgroundColor: 'rgba(217,119,6,0.12)',
              color: '#d97706',
            }}
          >
            {t('goal.noProgressWarning', {
              streak: goal.noProgressStreak,
              limit: goal.noProgressLimit ?? 0,
            })}
          </span>
        )}

        {goal.budgetTokens != null && (
          <span
            className="hidden shrink-0 font-mono text-[11px] tabular-nums sm:inline"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {formatCompactTokens(goal.tokensUsed)}/{formatCompactTokens(goal.budgetTokens)}
          </span>
        )}

        {(isRunning || isWaiting || isComplete) && (
          <span
            className="shrink-0 font-mono text-[11px] tabular-nums"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {formatElapsedCompact(elapsedMs)}
          </span>
        )}

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            data-testid="goal-turn-history-toggle"
            onClick={() => setHistoryExpanded((prev) => !prev)}
            title={t('goal.history.toggle')}
            aria-label={t('goal.history.toggle')}
            aria-expanded={historyExpanded}
            className="mo-hover inline-flex h-5 cursor-pointer items-center gap-0.5 rounded-md px-1"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            <History className="h-3 w-3" />
            {historyExpanded ? (
              <ChevronDown className="h-2.5 w-2.5" />
            ) : (
              <ChevronRight className="h-2.5 w-2.5" />
            )}
          </button>
          {!isComplete && (
            <button
              type="button"
              data-testid="goal-indicator-edit-btn"
              onClick={onEdit}
              title={t('goal.actions.edit')}
              aria-label={t('goal.actions.edit')}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              <SquarePen className="h-3 w-3" />
            </button>
          )}
          {goal.status === 'active' && !isWaiting && !isDormant && (
            <button
              type="button"
              data-testid="goal-indicator-pause-btn"
              disabled={pendingAction !== null}
              onClick={onPause}
              title={t('goal.actions.pause')}
              aria-label={t('goal.actions.pause')}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md disabled:cursor-wait disabled:opacity-50"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              {pendingAction === 'pause' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Pause className="h-3 w-3" />
              )}
            </button>
          )}
          {canResume && (
            <button
              type="button"
              data-testid="goal-indicator-resume-btn"
              disabled={pendingAction !== null}
              onClick={onResume}
              title={isWaiting ? t('goal.actions.wake') : t('goal.actions.resume')}
              aria-label={isWaiting ? t('goal.actions.wake') : t('goal.actions.resume')}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md disabled:cursor-wait disabled:opacity-50"
              style={{ color: 'var(--mo-accent-primary)' }}
            >
              {pendingAction === 'resume' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Play className="h-3 w-3" />
              )}
            </button>
          )}
          <button
            type="button"
            data-testid="goal-indicator-clear-btn"
            disabled={pendingAction !== null}
            onClick={onClear}
            title={isComplete ? t('goal.actions.dismiss') : t('goal.actions.clear')}
            aria-label={isComplete ? t('goal.actions.dismiss') : t('goal.actions.clear')}
            className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md disabled:cursor-wait disabled:opacity-50"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {pendingAction === 'clear' ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Trash2 className="h-3 w-3" />
            )}
          </button>
        </div>
      </div>

      {isComplete && (
        <div
          data-testid="goal-indicator-summary"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-[11px]"
          style={{
            borderColor: 'rgba(22,163,74,0.28)',
            backgroundColor: 'rgba(22,163,74,0.05)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <span className="min-w-0 flex-1 break-words">
            {detailReason || t('goal.complete.summary', {
              turns: goal.turnsUsed,
              tokens: formatCompactTokens(goal.tokensUsed),
            })}
          </span>
          <span className="shrink-0 font-mono text-[10.5px] tabular-nums" style={{ color: '#16a34a' }}>
            {t('goal.turns', { used: goal.turnsUsed })}
            {goal.tokensUsed > 0 ? ` · ${formatCompactTokens(goal.tokensUsed)}` : ''}
            {` · ${formatElapsedCompact(elapsedMs)}`}
          </span>
        </div>
      )}

      {(goal.status === 'blocked' || goal.status === 'budgetLimited' || goal.status === 'usageLimited') && detailReason && (
        <div
          data-testid="goal-indicator-reason"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-[11px]"
          style={{
            borderColor: 'rgba(220,38,38,0.28)',
            backgroundColor: 'rgba(220,38,38,0.05)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <span className="min-w-0 flex-1 break-words">{detailReason}</span>
          <span className="shrink-0 font-medium" style={{ color: '#dc2626' }}>
            {goal.status === 'budgetLimited'
              ? t('goal.hint.raiseBudgetOrResume')
              : t('goal.hint.replyOrResume')}
          </span>
        </div>
      )}

      {syncError && (
        <div
          data-testid="goal-indicator-sync-error"
          className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-[11px]"
          style={{
            borderColor: 'rgba(220,38,38,0.35)',
            backgroundColor: 'rgba(220,38,38,0.08)',
            color: '#dc2626',
          }}
        >
          <span className="min-w-0 flex-1 break-words">
            {t('goal.syncError', { error: syncError })}
          </span>
          {onDismissSyncError && (
            <button
              type="button"
              aria-label={t('goal.actions.dismiss')}
              onClick={onDismissSyncError}
              className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded"
              style={{ color: '#dc2626' }}
            >
              ×
            </button>
          )}
        </div>
      )}

      {historyExpanded && (
        <div
          data-testid="goal-turn-history-panel"
          className="max-h-36 space-y-1 overflow-y-auto rounded-lg border px-2.5 py-1.5 text-[11px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {turnHistory.length === 0 ? (
            <div style={{ color: 'var(--mo-fg-muted)' }}>{t('goal.history.empty')}</div>
          ) : (
            [...turnHistory].reverse().map((entry) => {
              const label = entry.trigger
                ? `${entry.outcome} (${entry.trigger})`
                : entry.outcome;
              const tokSuffix =
                entry.tokensUsed > 0 ? ` · ${formatCompactTokens(entry.tokensUsed)} tok` : '';
              return (
                <div
                  key={entry.id}
                  data-testid="goal-turn-history-entry"
                  className="flex items-center justify-between gap-2 font-mono text-[10.5px]"
                >
                  <span className="truncate">
                    #{entry.turnNumber} · {label}
                    {tokSuffix}
                  </span>
                  {entry.verdictStatus && (
                    <span className="shrink-0" style={{ color: 'var(--mo-fg-muted)' }}>
                      {entry.verdictStatus}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
