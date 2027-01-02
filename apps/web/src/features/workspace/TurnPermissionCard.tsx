import { AlertTriangle, Check, Loader2, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { PendingPermissionItem } from '../../lib/engineeringApi';
import { useDecisionInFlight } from './inFlightDecisionStore';

export interface PermissionCardEntry extends PendingPermissionItem {
  status: 'pending' | 'resolving' | 'allowed' | 'rejected';
  resolvedLabel?: string;
  errorText?: string | null;
}

export interface TurnPermissionCardProps {
  entry: PermissionCardEntry;
  t: (key: string) => string;
  onResolve: (
    requestId: string,
    decision: 'allow_once' | 'allow_session' | 'reject',
    optionId?: string,
  ) => void;
}

export function TurnPermissionCard({ entry, t, onResolve }: TurnPermissionCardProps) {
  const riskLabel =
    entry.riskLevel === 'critical'
      ? t('eng.perm.riskCritical')
      : entry.riskLevel === 'high'
        ? t('eng.perm.riskHigh')
        : entry.riskLevel === 'low'
          ? t('eng.perm.riskLow')
          : t('eng.perm.riskMedium');

  const isCriticalOrHigh = entry.riskLevel === 'critical' || entry.riskLevel === 'high';
  const riskColor =
    entry.riskLevel === 'critical'
      ? '#ef4444'
      : entry.riskLevel === 'high'
        ? '#f59e0b'
        : 'var(--mo-fg-secondary)';

  if (entry.status === 'allowed' || entry.status === 'rejected') {
    const allowed = entry.status === 'allowed';
    return (
      <div
        className="flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-secondary)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {allowed ? (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : (
            <X className="h-3.5 w-3.5 shrink-0 text-red-400" />
          )}
          <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            {entry.title}
          </span>
          {entry.detail && (
            <code className="hidden truncate font-mono text-[11px] opacity-75 sm:inline">
              {entry.detail}
            </code>
          )}
        </div>
        <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ backgroundColor: 'var(--mo-pill-bg)' }}>
          {entry.resolvedLabel ?? (allowed ? t('eng.perm.approvedOnce') : t('eng.perm.denied'))}
        </span>
      </div>
    );
  }

  const allowOnceOpt = entry.options.find((o) => o.kind === 'allow_once')?.optionId;
  const allowSessionOpt = entry.options.find((o) => o.kind === 'allow_always' || o.kind === 'allow_session')?.optionId;
  const rejectOpt = entry.options.find((o) => o.kind.startsWith('reject'))?.optionId;
  const decisionKey = `${entry.sessionId ?? 'global'}:${entry.requestId}`;
  const inFlightAction = useDecisionInFlight(decisionKey);
  const busy = entry.status === 'resolving' || inFlightAction !== null;

  return (
    <div
      className="rounded-2xl border p-3.5 shadow-sm"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: isCriticalOrHigh ? riskColor : 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isCriticalOrHigh ? (
            <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: riskColor }} />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
          )}
          <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('eng.perm.title')}
          </span>
          <span
            className="rounded-full border px-2 py-0.5 text-[10px] font-medium"
            style={{
              borderColor: isCriticalOrHigh ? riskColor : 'var(--mo-border-default)',
              color: riskColor,
            }}
          >
            {riskLabel}
          </span>
        </div>
        <span
          className="rounded-md px-2 py-0.5 font-mono text-[10px]"
          style={{
            backgroundColor: 'var(--mo-pill-bg)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {entry.harness} · {entry.kind}
        </span>
      </div>

      <div className="mt-2 text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
        {entry.title}
      </div>

      {entry.detail && (
        <pre
          className="mt-1.5 max-h-28 overflow-auto rounded-lg border px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          {entry.detail}
        </pre>
      )}

      {entry.riskReasons.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {entry.riskReasons.slice(0, 3).map((reason, idx) => (
            <li key={idx}>• {reason}</li>
          ))}
        </ul>
      )}

      {entry.errorText && (
        <div
          data-testid="permission-card-error"
          className="mt-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
          style={{
            borderColor: 'rgba(239, 68, 68, 0.35)',
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            color: '#ef4444',
          }}
        >
          {t('eng.perm.submitFailed')}: {entry.errorText}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {t('eng.perm.waiting')}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => onResolve(entry.requestId, 'reject', rejectOpt)}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium disabled:opacity-50"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: '#ef4444',
            }}
          >
            {inFlightAction === 'reject' ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>{t('eng.perm.submitting')}</span>
              </>
            ) : (
              <>
                <X className="h-3 w-3" />
                <span>{t('eng.perm.deny')}</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onResolve(entry.requestId, 'allow_session', allowSessionOpt)}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium disabled:opacity-50"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {inFlightAction === 'allow_session' ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>{t('eng.perm.submitting')}</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-3 w-3" />
                <span>{t('eng.perm.allowSession')}</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onResolve(entry.requestId, 'allow_once', allowOnceOpt)}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-3 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--mo-send-bg)',
              color: 'var(--mo-send-fg)',
            }}
          >
            {inFlightAction === 'allow_once' ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>{t('eng.perm.submitting')}</span>
              </>
            ) : (
              <>
                <Check className="h-3 w-3" />
                <span>{t('eng.perm.allowOnce')}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
