import { useEffect, useRef, useState } from 'react';
import { CompanionAvatar } from '../bots/CompanionAvatar';
import { CompanionPkPickerPopover } from '../bots/CompanionPkPickerPopover';
import { CompanionDmThreadsBar } from './CompanionDmThreadsBar';
import { AlertTriangle, KeyRound, LayoutGrid, Loader2, MoreHorizontal, RotateCcw, Settings2, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import { applyCompanionModelFix } from '../bots/companionModelHealth';
import {
  normalizeBotProfile,
} from '../bots/companionTypes';
import type { BotSummary } from './composerPalette';

function harnessSlugMatchesRoute(harness: string, routeLabel: string): boolean {
  const h = harness.toLowerCase().replace(/[^a-z0-9]/g, '');
  const r = routeLabel.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!h || h === 'auto' || !r) return true;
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
  onStartNewChat?: () => void;
  onSessionsMutated?: () => void;
  onPickStarter: (prompt: string) => void;
  onOpenSettings?: (botId: string) => void;
  onOpenGlance?: () => void;
  onOpenInputHandoff?: () => void;
}) {
  const { t } = useI18n();
  const [fixingRoute, setFixingRoute] = useState(false);
  const [fixError, setFixError] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const norm = normalizeBotProfile(bot);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [moreOpen]);

  const hasSecondaryActions = Boolean(allBots.length > 1 || onOpenGlance || onOpenInputHandoff);
  const isAutoHarness = norm.defaultHarness.trim().toLowerCase() === 'auto';
  const routeSwitched =
    !isAutoHarness &&
    Boolean(resolvedRouteLabel) &&
    !harnessSlugMatchesRoute(norm.defaultHarness, resolvedRouteLabel!);

  const handleResetRoute = async () => {
    if (fixingRoute) return;
    setFixingRoute(true);
    setFixError(null);
    try {
      await applyCompanionModelFix(bot, {
        harness: 'auto',
        model: null,
      });
      onSessionsMutated?.();
    } catch (err) {
      setFixError(err instanceof Error ? err.message : String(err));
    } finally {
      setFixingRoute(false);
    }
  };

  return (
    <div
      className="mb-4 w-full min-w-0 rounded-2xl border p-4"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-semibold"
          >
            <CompanionAvatar emoji={norm.avatar.emoji} color={norm.avatar.color} name={norm.name} />
          </div>
          <div className="min-w-0 flex-1">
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
                {isAutoHarness
                  ? (resolvedRouteLabel || t('common.auto'))
                  : (
                    <>
                      {norm.defaultHarness}
                      {norm.defaultModel ? ` · ${norm.defaultModel}` : ''}
                      {routeSwitched ? ` → ${resolvedRouteLabel}` : ''}
                    </>
                  )}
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
          {hasSecondaryActions && (
            <div ref={moreRef} className="relative">
              <button
                type="button"
                data-testid="companion-banner-more-btn"
                aria-expanded={moreOpen}
                aria-label={t('companionBanner.moreActions')}
                title={t('companionBanner.moreActions')}
                onClick={() => setMoreOpen((v) => !v)}
                className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: moreOpen ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
              {moreOpen && (
                <div
                  data-testid="companion-banner-more-menu"
                  role="menu"
                  className="mo-popover-panel absolute top-full right-0 z-40 mt-1.5 w-48 space-y-1 rounded-xl p-1.5 text-xs shadow-xl"
                >
                  {allBots.length > 1 && (
                    <div className="px-1 py-0.5">
                      <CompanionPkPickerPopover sourceBot={bot} allBots={allBots} />
                    </div>
                  )}
                  {onOpenGlance && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenGlance();
                      }}
                      className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      <LayoutGrid className="h-3.5 w-3.5 shrink-0 opacity-75" />
                      <span>{t('companionBanner.glanceBtn')}</span>
                    </button>
                  )}
                  {onOpenInputHandoff && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenInputHandoff();
                      }}
                      className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      <KeyRound className="h-3.5 w-3.5 shrink-0 opacity-75" />
                      <span>{t('companionBanner.secretBtn')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {routeSwitched && (
        <div
          data-testid="companion-banner-recovery-strip"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11.5px]"
          style={{
            backgroundColor: 'var(--mo-warning-bg)',
            borderColor: 'var(--mo-warning-border)',
            color: 'var(--mo-warning-fg)',
          }}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <AlertTriangle
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: 'var(--mo-warning-icon)' }}
            />
            <span className="truncate">
              {t('companionUx3.recovery.routeSwitchedHint', {
                configured: norm.defaultHarness,
                resolved: resolvedRouteLabel ?? '',
              })}
            </span>
          </span>
          <button
            type="button"
            data-testid="companion-banner-reset-btn"
            disabled={fixingRoute}
            onClick={() => void handleResetRoute()}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--mo-warning-btn-bg)',
              borderColor: 'var(--mo-warning-btn-border)',
              color: 'var(--mo-warning-btn-fg)',
            }}
          >
            {fixingRoute ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <RotateCcw className="h-2.5 w-2.5" />}
            <span>{t('companionUx3.recovery.resetDefault')}</span>
          </button>
          {fixError && (
            <span className="w-full text-[10.5px]" style={{ color: 'var(--mo-status-error)' }}>
              {fixError}
            </span>
          )}
        </div>
      )}

      {norm.avatar.starterPrompts.length > 0 && (
        <div className="mt-3 flex min-w-0 flex-wrap gap-1.5">
          {norm.avatar.starterPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              title={prompt}
              onClick={() => onPickStarter(prompt)}
              className="mo-hover inline-flex max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-left text-[11px] transition-colors"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span className="min-w-0 truncate">{prompt}</span>
            </button>
          ))}
        </div>
      )}

      {onSelectSession && (
        <CompanionDmThreadsBar
          bot={bot}
          activeSessionId={activeSessionId ?? null}
          onSelectSession={onSelectSession}
          onStartNewChat={() => onSelectSession(null)}
          onSessionsMutated={onSessionsMutated}
        />
      )}
    </div>
  );
}
