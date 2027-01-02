import { useEffect, useRef, useState } from 'react';
import { Eraser, Loader2, Minimize2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiInput } from '../../components/ui';
import { formatCompactTokens } from './sessionTelemetry';
import {
  CONTEXT_COMPACTING_EVENT,
  CONTEXT_USAGE_SNAPSHOT_EVENT,
  TRIGGER_CONTEXT_COMPACT_EVENT,
  type SessionContextUsage,
} from './contextCompaction';

let latestContextUsage: SessionContextUsage = {
  estimatedTokens: 0,
  maxTokens: 128_000,
  ratio: 0,
  percent: 0,
  level: 'ok',
  messageCount: 0,
};

export function publishContextUsageSnapshot(snapshot: SessionContextUsage): void {
  latestContextUsage = snapshot;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CONTEXT_USAGE_SNAPSHOT_EVENT, { detail: snapshot }));
  }
}

export function getLatestContextUsage(): SessionContextUsage {
  return latestContextUsage;
}

export function ComposerContextRing({
  onClearContext,
}: {
  onClearContext?: () => void;
}) {
  const { t } = useI18n();
  const [usage, setUsage] = useState<SessionContextUsage>(latestContextUsage);
  const [open, setOpen] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [focusNote, setFocusNote] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setUsage(latestContextUsage);
    const sync = (ev: Event) => {
      const next = (ev as CustomEvent<SessionContextUsage>).detail;
      if (next) setUsage(next);
    };
    const syncCompacting = (ev: Event) => {
      const detail = (ev as CustomEvent<{ compacting?: boolean }>).detail;
      setCompacting(Boolean(detail?.compacting));
    };
    window.addEventListener(CONTEXT_USAGE_SNAPSHOT_EVENT, sync);
    window.addEventListener(CONTEXT_COMPACTING_EVENT, syncCompacting);
    return () => {
      window.removeEventListener(CONTEXT_USAGE_SNAPSHOT_EVENT, sync);
      window.removeEventListener(CONTEXT_COMPACTING_EVENT, syncCompacting);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (usage.messageCount === 0) return null;

  const radius = 7;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(1, Math.max(0.04, usage.ratio)));
  const ringColor =
    usage.level === 'high'
      ? '#ef4444'
      : usage.level === 'warn'
        ? '#f59e0b'
        : 'var(--mo-accent-primary)';

  const handleCompact = () => {
    if (compacting) return;
    window.dispatchEvent(
      new CustomEvent(TRIGGER_CONTEXT_COMPACT_EVENT, {
        detail: { focusInstruction: focusNote.trim() || undefined },
      }),
    );
    setFocusNote('');
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative flex shrink-0 items-center">
      <button
        type="button"
        data-testid="composer-context-ring"
        onClick={() => setOpen((v) => !v)}
        aria-label={t('contextRing.aria', { percent: usage.percent })}
        title={t('contextRing.title', {
          used: formatCompactTokens(usage.estimatedTokens),
          max: formatCompactTokens(usage.maxTokens),
          percent: usage.percent,
        })}
        className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full"
      >
        {compacting ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: ringColor }} />
        ) : (
        <svg width="20" height="20" viewBox="0 0 20 20" className="-rotate-90">
          <circle
            cx="10"
            cy="10"
            r={radius}
            fill="none"
            stroke="var(--mo-border-default)"
            strokeWidth="2.2"
          />
          <circle
            cx="10"
            cy="10"
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
        )}
      </button>

      {open && (
        <div
          data-testid="composer-context-popover"
          className="absolute right-0 bottom-9 z-40 w-64 space-y-2.5 rounded-xl border p-3 text-xs shadow-lg"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">{t('contextRing.header')}</span>
            <span
              className="rounded-full px-1.5 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor:
                  usage.level === 'high'
                    ? 'rgba(239,68,68,0.14)'
                    : usage.level === 'warn'
                      ? 'rgba(245,158,11,0.14)'
                      : 'var(--mo-pill-bg)',
                color: ringColor,
              }}
            >
              {usage.percent}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--mo-bg-surface)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.max(4, Math.min(100, usage.percent))}%`,
                backgroundColor: ringColor,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            <span>
              {formatCompactTokens(usage.estimatedTokens)} / {formatCompactTokens(usage.maxTokens)} tok
            </span>
            <span>{t('contextRing.msgCount', { count: usage.messageCount })}</span>
          </div>
          <UiInput
            value={focusNote}
            onChange={(e) => setFocusNote(e.target.value)}
            placeholder={t('contextRing.focusPlaceholder')}
            className="text-[11px]"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="context-compact-btn"
              disabled={compacting}
              onClick={handleCompact}
              className={`inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-lg px-2.5 text-[11px] font-medium ${
                compacting ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
              }`}
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              {compacting ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>{t('contextRing.compactingBtn')}</span>
                </>
              ) : (
                <>
                  <Minimize2 className="h-3 w-3" />
                  <span>{t('contextRing.compactBtn')}</span>
                </>
              )}
            </button>
            <button
              type="button"
              data-testid="context-clear-btn"
              onClick={() => {
                setOpen(false);
                if (onClearContext) {
                  onClearContext();
                } else {
                  window.dispatchEvent(new CustomEvent('mateone:trigger-context-clear'));
                }
              }}
              className="mo-hover inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              title={t('contextRing.clearBtn')}
            >
              <Eraser className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
