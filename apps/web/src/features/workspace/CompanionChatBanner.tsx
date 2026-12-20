import { useState } from 'react';
import { CompanionAvatar } from '../bots/CompanionAvatar';
import { CompanionPkPickerPopover } from '../bots/CompanionPkPickerPopover';
import { CompanionDmThreadsBar } from './CompanionDmThreadsBar';
import { AlertTriangle, KeyRound, LayoutGrid, Loader2, RotateCcw, Settings2, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import { applyCompanionModelFix } from '../bots/companionModelHealth';
import {
  normalizeBotProfile,
} from '../bots/companionTypes';
import type { BotSummary } from './composerPalette';

function harnessSlugMatchesRoute(harness: string, routeLabel: string): boolean {
  const h = harness.toLowerCase().replace(/[^a-z0-9]/g, '');
  const r = routeLabel.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!h || !r) return true;
  if (r.includes(h) || h.includes(r)) return true;
  if (h === 'claudecode' && r.includes('claude')) return true;
  if (h === 'qoderclicn' && r.includes('qoder')) return true;
  return false;
}

export function CompanionChatBanner({
  bot,
  allBots = [],
  resolvedRouteLabel,
  activeSessionId,
  onSelectSession,
  onSessionsMutated,
  onPickStarter,
  onOpenSettings,
  onOpenGlance,
  onOpenInputHandoff,
}: {
  bot: BotSummary;
  allBots?: BotSummary[];
  isZh?: boolean;
  resolvedRouteLabel?: string | null;
  activeSessionId?: string | null;
  onSelectSession?: (sessionId: string | null) => void;
  onSessionsMutated?: () => void;
  onPickStarter: (prompt: string) => void;
  onOpenSettings?: (botId: string) => void;
  onOpenGlance?: () => void;
  onOpenInputHandoff?: () => void;
}) {
  const { t } = useI18n();
  const [fixingRoute, setFixingRoute] = useState(false);
  const norm = normalizeBotProfile(bot);
  const routeSwitched =
    Boolean(resolvedRouteLabel) && !harnessSlugMatchesRoute(norm.defaultHarness, resolvedRouteLabel!);

  const handleResetRoute = async () => {
    if (fixingRoute) return;
    setFixingRoute(true);
    try {
      await applyCompanionModelFix(bot, {
        harness: resolvedRouteLabel && !resolvedRouteLabel.includes(' ')
          ? resolvedRouteLabel
          : norm.defaultHarness,
        model: null,
      });
      onSessionsMutated?.();
    } finally {
      setFixingRoute(false);
    }
  };

  return (
    <div
      className="mb-4 w-full rounded-2xl border p-4"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-semibold"
          >
            <CompanionAvatar emoji={norm.avatar.emoji} color={norm.avatar.color} name={norm.name} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {norm.name}
              </span>
              <span
                data-testid="companion-banner-route-badge"
                className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                title={
                  routeSwitched
                    ? t('companionBanner.routeSwitched', {
                        configured: norm.defaultHarness,
                        resolved: resolvedRouteLabel ?? '',
                      })
                    : undefined
                }
              >
                {norm.defaultHarness}
                {norm.defaultModel ? ` · ${norm.defaultModel}` : ''}
                {routeSwitched ? ` → ${resolvedRouteLabel}` : ''}
              </span>
              {norm.capabilities.permissionPolicy !== 'default' && (
                <span
                  className="rounded-full px-2 py-0.5 text-[10px]"
                  style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                >
                  {norm.capabilities.permissionPolicy === 'plan'
                    ? t('companionBanner.planOnly')
                    : t('companionBanner.autoEdit')}
                </span>
              )}
            </div>
            {(norm.rolePrompt || norm.systemInstructions) && (
              <p
                className="mt-1 line-clamp-2 text-xs leading-relaxed"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {norm.rolePrompt || norm.systemInstructions}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {allBots.length > 1 && (
            <CompanionPkPickerPopover sourceBot={bot} allBots={allBots} />
          )}
          {onOpenGlance && (
            <button
              type="button"
              onClick={onOpenGlance}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <LayoutGrid className="h-3 w-3" />
              <span>{t('companionBanner.glanceBtn')}</span>
            </button>
          )}
          {onOpenInputHandoff && (
            <button
              type="button"
              onClick={onOpenInputHandoff}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <KeyRound className="h-3 w-3" />
              <span>{t('companionBanner.secretBtn')}</span>
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              onClick={() => onOpenSettings(norm.id)}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <Settings2 className="h-3 w-3" />
              <span>{t('companionBanner.settingsBtn')}</span>
            </button>
          )}
        </div>
      </div>

      {routeSwitched && (
        <div
          data-testid="companion-banner-recovery-strip"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-800 dark:text-amber-200"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="truncate">
              {t('companionUx3.recovery.routeSwitchedHint', {
                configured: norm.defaultHarness,
                resolved: resolvedRouteLabel ?? '',
              })}
            </span>
          </span>
          <button
            type="button"
            disabled={fixingRoute}
            onClick={() => void handleResetRoute()}
            className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-medium disabled:opacity-50"
          >
            {fixingRoute ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <RotateCcw className="h-2.5 w-2.5" />}
            <span>{t('companionUx3.recovery.resetDefault')}</span>
          </button>
        </div>
      )}

      {norm.avatar.starterPrompts.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {norm.avatar.starterPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onPickStarter(prompt)}
              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition-colors"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span className="truncate">{prompt}</span>
            </button>
          ))}
        </div>
      )}

      {onSelectSession && (
        <CompanionDmThreadsBar
          bot={bot}
          activeSessionId={activeSessionId ?? null}
          onSelectSession={onSelectSession}
          onSessionsMutated={onSessionsMutated}
        />
      )}
    </div>
  );
}
