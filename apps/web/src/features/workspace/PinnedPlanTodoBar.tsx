import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ListChecks,
  Loader2,
  Play,
  Quote,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { PlanTodoStatus, SessionPlanSnapshot } from './planTodoProjection';

export function PinnedPlanTodoBar({
  sessionId,
  plan,
  streaming,
  onContinueNextStep,
  onQuoteStep,
}: {
  sessionId: string | null;
  plan: SessionPlanSnapshot | null;
  streaming: boolean;
  onContinueNextStep?: (stepText: string) => void;
  onQuoteStep?: (stepText: string) => void;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, PlanTodoStatus>>({});

  useEffect(() => {
    setOverrides({});
    setDismissedKey(null);
    setExpanded(false);
  }, [sessionId]);

  useEffect(() => {
    setOverrides({});
  }, [plan?.originKey]);

  const effectiveItems = useMemo(() => {
    if (!plan) return [];
    return plan.items.map((item) => ({
      ...item,
      status: overrides[item.id] ?? item.status,
    }));
  }, [plan, overrides]);

  if (!plan || effectiveItems.length === 0 || dismissedKey === plan.originKey) {
    return null;
  }

  const completedCount = effectiveItems.filter((i) => i.status === 'completed').length;
  const totalCount = effectiveItems.length;
  const allDone = completedCount === totalCount;
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const activeStep = effectiveItems.find((i) => i.status === 'in_progress');
  const nextPendingStep = effectiveItems.find((i) => i.status === 'pending');
  const headline = allDone
    ? t('planBar.allDone', { count: totalCount })
    : activeStep?.text ?? nextPendingStep?.text ?? t('planBar.title');

  const toggleItemStatus = (id: string, current: PlanTodoStatus) => {
    const next: PlanTodoStatus = current === 'completed' ? 'pending' : 'completed';
    setOverrides((prev) => ({ ...prev, [id]: next }));
  };

  return (
    <div
      data-testid="pinned-plan-todo-bar"
      className="mb-2 overflow-hidden rounded-2xl border text-xs shadow-sm"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: allDone
          ? 'rgba(16, 185, 129, 0.35)'
          : 'var(--mo-border-default)',
        color: 'var(--mo-fg-primary)',
      }}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
          aria-expanded={expanded}
        >
          {allDone ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : streaming || activeStep ? (
            <Loader2
              className="h-3.5 w-3.5 shrink-0 animate-spin"
              style={{ color: 'var(--mo-accent-primary)' }}
            />
          ) : (
            <ListChecks className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
          )}
          <span className="truncate font-medium">{headline}</span>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className="hidden font-mono text-[10px] tabular-nums sm:inline"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {t('planBar.progress', { done: completedCount, total: totalCount })}
          </span>
          <div
            className="hidden h-1.5 w-16 overflow-hidden rounded-full sm:block"
            style={{ backgroundColor: 'var(--mo-bg-canvas)' }}
          >
            <div
              className="h-full rounded-full transition-all duration-200"
              style={{
                width: `${pct}%`,
                backgroundColor: allDone ? '#10b981' : 'var(--mo-accent-primary)',
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={t('planBar.title')}
            className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setDismissedKey(plan.originKey)}
            aria-label="Dismiss plan"
            className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {expanded && (
        <div
          className="space-y-1 border-t px-3 py-2"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
          }}
        >
          <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
            {effectiveItems.map((item) => {
              const isDone = item.status === 'completed';
              const isRunning = item.status === 'in_progress';
              return (
                <div
                  key={item.id}
                  className="group flex items-start justify-between gap-2 rounded-lg px-1.5 py-1 hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <button
                    type="button"
                    onClick={() => toggleItemStatus(item.id, item.status)}
                    className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-left"
                  >
                    {isDone ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    ) : isRunning ? (
                      <Loader2
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin"
                        style={{ color: 'var(--mo-accent-primary)' }}
                      />
                    ) : (
                      <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-45" />
                    )}
                    <span
                      className={`text-[11.5px] leading-snug ${
                        isDone ? 'line-through opacity-55' : ''
                      }`}
                    >
                      {item.text}
                    </span>
                  </button>
                  {onQuoteStep && (
                    <button
                      type="button"
                      onClick={() => onQuoteStep(item.text)}
                      title={t('planBar.quoteStep')}
                      aria-label={t('planBar.quoteStep')}
                      className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-80"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      <Quote className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {!streaming && (activeStep || nextPendingStep) && onContinueNextStep && (
            <div className="flex justify-end border-t pt-2" style={{ borderColor: 'var(--mo-border-default)' }}>
              <button
                type="button"
                data-testid="plan-continue-next-btn"
                onClick={() => onContinueNextStep((activeStep ?? nextPendingStep)!.text)}
                className="mo-send-btn inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>{t('planBar.continueNext')}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
