import { useState } from 'react';
import { AlertTriangle, Loader2, RotateCcw, Settings2, Wrench } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { RawBotProfile } from './companionTypes';
import {
  applyCompanionModelFix,
  type CompanionModelIssue,
} from './companionModelHealth';

export function CompanionModelRecoveryBanner({
  bot,
  issue,
  runtimeError,
  compact = false,
  onFixed,
  onOpenSettings,
}: {
  bot: RawBotProfile;
  issue?: CompanionModelIssue | null;
  runtimeError?: string;
  compact?: boolean;
  onFixed?: () => void;
  onOpenSettings?: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<'switch' | 'reset' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recommendedHarness = issue?.recommendedHarness ?? 'codex';
  const recommendedModel = issue?.recommendedModel ?? null;

  const message = issue
    ? issue.kind === 'missing_harness'
      ? t('companionUx3.recovery.missingHarness', {
          harness: issue.configuredHarness,
        })
      : t('companionUx3.recovery.missingModel', {
          model: issue.configuredModel ?? '',
        })
    : runtimeError
      ? t('companionUx3.recovery.runtimeTitle')
      : t('companionUx3.recovery.missingHarness', { harness: bot.defaultHarness });

  const handleFix = async (kind: 'switch' | 'reset') => {
    if (busy) return;
    setBusy(kind);
    setErrorMsg(null);
    try {
      await applyCompanionModelFix(bot, {
        harness: kind === 'switch' ? recommendedHarness : 'auto',
        model: kind === 'switch' ? recommendedModel : null,
      });
      onFixed?.();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      data-testid="companion-model-recovery-card"
      className={`rounded-xl border ${
        compact ? 'px-2.5 py-2 text-[11px]' : 'px-3 py-2.5 text-xs'
      }`}
      style={{
        backgroundColor: 'var(--mo-warning-bg)',
        borderColor: 'var(--mo-warning-border)',
        color: 'var(--mo-warning-fg)',
      }}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle
          className="mt-0.5 h-3.5 w-3.5 shrink-0"
          style={{ color: 'var(--mo-warning-icon)' }}
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="leading-snug font-medium">{message}</div>
          {errorMsg && (
            <div className="text-[10px]" style={{ color: 'var(--mo-status-error)' }}>
              {errorMsg}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="companion-recovery-switch-btn"
              disabled={Boolean(busy)}
              onClick={() => void handleFix('switch')}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
              style={{
                backgroundColor: 'var(--mo-warning-btn-bg)',
                borderColor: 'var(--mo-warning-btn-border)',
                color: 'var(--mo-warning-btn-fg)',
              }}
            >
              {busy === 'switch' ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Wrench className="h-2.5 w-2.5" />}
              <span>{t('companionUx3.recovery.switchRecommended', { target: recommendedHarness })}</span>
            </button>
            <button
              type="button"
              data-testid="companion-recovery-reset-btn"
              disabled={Boolean(busy)}
              onClick={() => void handleFix('reset')}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
              style={{
                borderColor: 'var(--mo-warning-border)',
                color: 'var(--mo-warning-fg)',
              }}
            >
              {busy === 'reset' ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <RotateCcw className="h-2.5 w-2.5" />}
              <span>{t('companionUx3.recovery.resetDefault')}</span>
            </button>
            {onOpenSettings && (
              <button
                type="button"
                data-testid="companion-recovery-settings-btn"
                onClick={onOpenSettings}
                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border border-current/25 px-2 py-0.5 text-[10px]"
              >
                <Settings2 className="h-2.5 w-2.5" />
                <span>{t('companionUx3.recovery.openSettings')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
