import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownToLine, ExternalLink, Sparkles, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { isTauriDesktop } from '../../lib/connection';
import { openExternalUrl } from '../../lib/externalLink';
import { installDesktopAppUpdate, type DesktopAppUpdateInfo } from '../../lib/localRuntime';
import {
  aggregateReleaseNotes,
  CATEGORY_DOT_VAR,
  isDismissedToday,
  parseMarkdownReleaseNotes,
  RELEASE_BUNDLES,
  setDismissedToday,
  type ReleaseNoteCategory,
} from './releaseNotesData';

const GITHUB_RELEASES_URL = 'https://github.com/mateaix/mateone/releases';

export interface WhatsNewModalProps {
  open: boolean;
  onClose: () => void;
  updateInfo?: DesktopAppUpdateInfo | null;
  initialScope?: 'latest' | 'recent';
}

function renderFormattedText(text: string) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="mo-chip-file mx-0.5 inline-block rounded px-1 py-px font-mono text-[11.5px] leading-snug"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={idx} className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function WhatsNewModal({
  open,
  onClose,
  updateInfo = null,
  initialScope = 'latest',
}: WhatsNewModalProps) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const isDesktop = isTauriDesktop();
  const [scope, setScope] = useState<'latest' | 'recent'>(initialScope);
  const [dismissToday, setDismissTodayState] = useState(() => isDismissedToday());
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [activeNavKey, setActiveNavKey] = useState<string>('');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setScope(initialScope);
    setDismissTodayState(isDismissedToday());
    setInstallError(null);
  }, [open, initialScope]);

  const allBundles = useMemo(() => {
    if (
      updateInfo?.updateAvailable &&
      updateInfo.latestVersion &&
      !RELEASE_BUNDLES.some(
        (b) => b.version === updateInfo.latestVersion!.replace(/^v/i, '').trim(),
      ) &&
      updateInfo.releaseNotes?.trim()
    ) {
      const parsed = parseMarkdownReleaseNotes(
        updateInfo.latestVersion,
        updateInfo.releaseNotes,
        updateInfo.releaseDate ?? '',
      );
      return [parsed, ...RELEASE_BUNDLES];
    }
    return RELEASE_BUNDLES;
  }, [updateInfo]);

  const activeBundles = useMemo(() => {
    if (scope === 'latest') return allBundles.slice(0, 1);
    return allBundles;
  }, [allBundles, scope]);

  const groups = useMemo(
    () => aggregateReleaseNotes(activeBundles, isZh),
    [activeBundles, isZh],
  );

  const displayVersion = activeBundles[0]?.version ?? RELEASE_BUNDLES[0].version;
  const oldestVersion = activeBundles[activeBundles.length - 1]?.version ?? displayVersion;

  useEffect(() => {
    if (!open) return;
    if (groups.length > 0 && !activeNavKey) {
      setActiveNavKey(`cat:${groups[0].category}`);
    }
  }, [open, groups, activeNavKey]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const container = scrollRef.current;
      if (!container) return;
      const topThreshold = container.getBoundingClientRect().top + 88;
      const anchors = container.querySelectorAll<HTMLElement>('[data-whats-new-anchor]');
      let matched = '';
      for (const el of anchors) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= topThreshold) {
          matched = el.dataset.whatsNewAnchor ?? '';
        } else {
          break;
        }
      }
      if (matched) setActiveNavKey(matched);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const scrollToAnchor = (key: string) => {
    setActiveNavKey(key);
    const container = scrollRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(`[data-whats-new-anchor="${key}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleToggleDismiss = (checked: boolean) => {
    setDismissTodayState(checked);
    setDismissedToday(checked);
  };

  const handleInstall = async () => {
    if (!isDesktop || installing) return;
    setInstalling(true);
    setInstallError(null);
    try {
      await installDesktopAppUpdate();
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : String(err));
      setInstalling(false);
    }
  };

  const catLabel = (cat: ReleaseNoteCategory) => t(`whatsNew.cat.${cat}`);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-modal-title"
      data-testid="whats-new-modal"
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
      style={{
        backgroundColor: 'rgba(0, 0, 0, 0.34)',
        backdropFilter: 'blur(3px)',
      }}
      onClick={onClose}
    >
      <div
        className="flex h-[min(680px,82vh)] w-[min(860px,94vw)] flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-composer-bg)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
          boxShadow: 'var(--mo-popover-shadow)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex h-13 shrink-0 items-center justify-between gap-3 border-b px-5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <h2
              id="whats-new-modal-title"
              className="truncate text-[15px] font-semibold tracking-tight"
              style={{ color: 'var(--mo-fg-primary)' }}
            >
              v{displayVersion} {t('whatsNew.titleSuffix')}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              className="inline-flex items-center rounded-lg border p-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-elevated)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <button
                type="button"
                data-testid="whats-new-scope-latest"
                onClick={() => {
                  setScope('latest');
                  scrollRef.current?.scrollTo({ top: 0 });
                }}
                className="cursor-pointer rounded-md px-2 py-1 font-medium transition-colors"
                style={{
                  backgroundColor: scope === 'latest' ? 'var(--mo-bg-surface)' : 'transparent',
                  color: scope === 'latest' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {t('whatsNew.scopeLatest', { version: displayVersion })}
              </button>
              <button
                type="button"
                data-testid="whats-new-scope-recent"
                onClick={() => {
                  setScope('recent');
                  scrollRef.current?.scrollTo({ top: 0 });
                }}
                className="cursor-pointer rounded-md px-2 py-1 font-medium transition-colors"
                style={{
                  backgroundColor: scope === 'recent' ? 'var(--mo-bg-surface)' : 'transparent',
                  color: scope === 'recent' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {t('whatsNew.scopeRecent', { count: allBundles.length })}
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Two-Pane Body */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left Category & Module Index */}
          <nav
            aria-label={t('whatsNew.titleSuffix')}
            className="hidden w-[196px] shrink-0 space-y-1 overflow-y-auto border-r p-3 sm:block"
            style={{
              backgroundColor: 'var(--mo-bg-sidebar)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            {groups.map((grp) => {
              const catKey = `cat:${grp.category}`;
              const isCatActive = activeNavKey === catKey;
              return (
                <div key={grp.category} className="space-y-0.5">
                  <button
                    type="button"
                    data-testid={`whats-new-nav-${grp.category}`}
                    onClick={() => scrollToAnchor(catKey)}
                    className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors"
                    style={{
                      backgroundColor: isCatActive ? 'var(--mo-tone-neutral-bg)' : 'transparent',
                      color: isCatActive ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                      fontWeight: isCatActive ? 600 : 500,
                    }}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2 truncate">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: CATEGORY_DOT_VAR[grp.category] }}
                      />
                      <span className="truncate">{catLabel(grp.category)}</span>
                    </span>
                    <span
                      className="shrink-0 font-mono text-[11px] tabular-nums"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      {grp.count}
                    </span>
                  </button>
                  {grp.modules.map((mod) => {
                    const modKey = `mod:${mod.id}`;
                    const isModActive = activeNavKey === modKey;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => scrollToAnchor(modKey)}
                        className="mo-hover flex w-full cursor-pointer items-center justify-between rounded-md py-1 pl-6 pr-2.5 text-left text-[12px] transition-colors"
                        style={{
                          backgroundColor: isModActive ? 'var(--mo-tone-neutral-bg)' : 'transparent',
                          color: isModActive ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                          fontWeight: isModActive ? 550 : 400,
                        }}
                      >
                        <span className="truncate">{mod.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>

          {/* Right Structured Change Log */}
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="min-w-0 flex-1 space-y-5 overflow-y-auto px-6 py-4"
            style={{ backgroundColor: 'var(--mo-bg-surface)' }}
          >
            <div className="text-[12px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {scope === 'latest'
                ? t('whatsNew.summarySingle', {
                    total: allBundles.length,
                    version: displayVersion,
                    date: activeBundles[0]?.date ?? '',
                  })
                : t('whatsNew.summaryRange', {
                    total: allBundles.length,
                    shown: activeBundles.length,
                    from: oldestVersion,
                    to: displayVersion,
                  })}
            </div>

            {updateInfo?.updateAvailable && updateInfo.latestVersion && (
              <div
                className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-[12px]"
                style={{
                  backgroundColor: 'var(--mo-tone-accent-bg)',
                  borderColor: 'var(--mo-tone-accent-border)',
                  color: 'var(--mo-tone-accent-fg)',
                }}
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>{t('whatsNew.updateBanner', { version: updateInfo.latestVersion })}</span>
              </div>
            )}

            {installError && (
              <div
                className="rounded-xl border px-3 py-2 text-[12px]"
                style={{
                  backgroundColor: 'var(--mo-tone-danger-bg)',
                  borderColor: 'var(--mo-tone-danger-border)',
                  color: 'var(--mo-tone-danger-fg)',
                }}
              >
                {installError}
              </div>
            )}

            {groups.map((grp) => (
              <section
                key={grp.category}
                data-whats-new-anchor={`cat:${grp.category}`}
                className="space-y-3 scroll-mt-4"
              >
                <h3 className="flex items-center gap-2 text-[13.5px] font-semibold">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: CATEGORY_DOT_VAR[grp.category] }}
                  />
                  <span style={{ color: 'var(--mo-fg-primary)' }}>{catLabel(grp.category)}</span>
                  <span
                    className="font-mono text-[12px] font-normal tabular-nums"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {grp.count}
                  </span>
                </h3>

                <div className="space-y-3.5 pl-4">
                  {grp.modules.map((mod) => (
                    <div
                      key={mod.id}
                      data-whats-new-anchor={`mod:${mod.id}`}
                      className="space-y-1.5 scroll-mt-4"
                    >
                      <div
                        className="text-[12px] font-medium"
                        style={{ color: 'var(--mo-fg-secondary)' }}
                      >
                        {mod.label}
                      </div>
                      <ul className="space-y-2">
                        {mod.entries.map((entry) => (
                          <li
                            key={entry.id}
                            className="flex items-start gap-2 text-[13px] leading-[1.68]"
                            style={{ color: 'var(--mo-fg-primary)' }}
                          >
                            <span
                              aria-hidden="true"
                              className="mt-[9px] h-1 w-1 shrink-0 rounded-full"
                              style={{ backgroundColor: 'var(--mo-fg-muted)' }}
                            />
                            <div className="min-w-0 flex-1">
                              {renderFormattedText(isZh ? entry.textZh : entry.textEn)}
                              {entry.ref && (
                                <button
                                  type="button"
                                  onClick={() => void openExternalUrl(entry.ref!.url)}
                                  className="ml-1.5 inline cursor-pointer font-mono text-[12px] hover:underline"
                                  style={{ color: 'var(--mo-tone-accent-fg)' }}
                                >
                                  ({entry.ref.label})
                                </button>
                              )}
                              <span
                                className="ml-2 inline-block font-mono text-[11px] tabular-nums"
                                style={{ color: 'var(--mo-fg-muted)' }}
                              >
                                v{entry.version}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex h-13 shrink-0 items-center justify-between gap-3 border-t px-5"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <label
            className="inline-flex cursor-pointer select-none items-center gap-2 text-[12px]"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            <input
              type="checkbox"
              data-testid="whats-new-dismiss-today"
              checked={dismissToday}
              onChange={(e) => handleToggleDismiss(e.target.checked)}
              className="h-3.5 w-3.5 cursor-pointer rounded accent-[var(--mo-tone-accent-solid)]"
            />
            <span>{t('whatsNew.dismissToday')}</span>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void openExternalUrl(GITHUB_RELEASES_URL)}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <span>{t('whatsNew.releasesLink')}</span>
              <ExternalLink className="h-3 w-3" />
            </button>

            {updateInfo?.updateAvailable && isDesktop ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="mo-hover inline-flex h-8 cursor-pointer items-center rounded-lg border px-3 text-[12px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  {t('whatsNew.closeBtn')}
                </button>
                <button
                  type="button"
                  data-testid="whats-new-install-btn"
                  disabled={installing}
                  onClick={() => void handleInstall()}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium transition-opacity hover:opacity-90 disabled:opacity-55"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                  <span>{installing ? t('whatsNew.installingBtn') : t('whatsNew.installNowBtn')}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                data-testid="whats-new-close-btn"
                onClick={onClose}
                className="inline-flex h-8 cursor-pointer items-center rounded-lg px-4 text-[12px] font-medium transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                {t('whatsNew.closeBtn')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
