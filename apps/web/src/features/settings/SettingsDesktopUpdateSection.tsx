import { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, CheckCircle2, ExternalLink, RefreshCw, Sparkles } from 'lucide-react';
import { isTauriDesktop } from '../../lib/connection';
import {
  checkDesktopAppUpdate,
  getDesktopRuntimeInfo,
  installDesktopAppUpdate,
  type DesktopAppUpdateInfo,
} from '../../lib/localRuntime';
import { useI18n } from '../../i18n';
import { UiButton } from '../../components/ui';
import { openWhatsNewModal, publishDesktopUpdateInfo } from '../updates/releaseNotesData';

const GITHUB_RELEASES_URL = 'https://github.com/mateaix/mateone/releases';
const GITEE_RELEASES_URL = 'https://gitee.com/mateos/mateone/releases';

export function SettingsDesktopUpdateSection() {
  const { t } = useI18n();
  const isDesktop = isTauriDesktop();
  const [currentVersion, setCurrentVersion] = useState('0.3.3-SNAPSHOT');
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [info, setInfo] = useState<DesktopAppUpdateInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isDesktop) return;
    void getDesktopRuntimeInfo().then((rt) => {
      if (rt?.appVersion) {
        setCurrentVersion(rt.appVersion);
      }
    });
  }, [isDesktop]);

  const handleCheck = useCallback(async () => {
    if (!isDesktop || checking) return;
    setChecking(true);
    setError(null);
    try {
      const result = await checkDesktopAppUpdate();
      setInfo(result);
      publishDesktopUpdateInfo(result);
      if (result.currentVersion) {
        setCurrentVersion(result.currentVersion);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  }, [checking, isDesktop]);

  const handleInstall = useCallback(async () => {
    if (!isDesktop || installing) return;
    setInstalling(true);
    setError(null);
    try {
      await installDesktopAppUpdate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setInstalling(false);
    }
  }, [installing, isDesktop]);

  const firstLineSummary = info?.releaseNotes
    ? info.releaseNotes.trim().split(/\r?\n/)[0]?.slice(0, 120) ?? ''
    : '';

  return (
    <section
      data-testid="settings-desktop-update-section"
      className="space-y-3 rounded-2xl border p-5"
      style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Sparkles className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{t('settings.update.title')}</span>
            <span
              className="rounded-full px-2 py-0.5 font-mono text-[10px] font-medium"
              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
            >
              v{currentVersion}
            </span>
          </h3>
          <p className="mt-1 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('settings.update.desc')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <UiButton
            variant="secondary"
            size="sm"
            data-testid="open-whats-new-btn"
            onClick={() => openWhatsNewModal({ updateInfo: info })}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t('whatsNew.viewNotesBtn')}</span>
          </UiButton>
          {isDesktop && (
            <UiButton
              variant="secondary"
              size="sm"
              data-testid="desktop-update-check-btn"
              disabled={checking || installing}
              onClick={() => void handleCheck()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? t('settings.update.checking') : t('settings.update.checkBtn')}</span>
            </UiButton>
          )}
          <a
            href={GITHUB_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mo-hover inline-flex h-8 items-center gap-1 rounded-xl border px-3 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <span>GitHub</span>
            <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href={GITEE_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mo-hover inline-flex h-8 items-center gap-1 rounded-xl border px-3 text-xs"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <span>Gitee</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {!isDesktop && (
        <div
          className="rounded-xl border px-3 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          {t('settings.update.webHint')}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500">
          {error}
        </div>
      )}

      {info && !info.updateAvailable && (
        <div
          className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-tone-success-bg)',
            borderColor: 'var(--mo-tone-success-border)',
            color: 'var(--mo-tone-success-fg)',
          }}
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{t('settings.update.upToDate', { version: currentVersion })}</span>
        </div>
      )}

      {info?.updateAvailable && info.latestVersion && (
        <div
          className="space-y-2.5 rounded-xl border p-3.5 text-xs"
          style={{
            backgroundColor: 'var(--mo-tone-accent-bg)',
            borderColor: 'var(--mo-tone-accent-border)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('settings.update.availableTitle', { version: info.latestVersion })}
            </span>
            <UiButton
              variant="primary"
              size="sm"
              data-testid="desktop-update-install-btn"
              disabled={installing}
              onClick={() => void handleInstall()}
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span>{installing ? t('settings.update.installing') : t('settings.update.installBtn')}</span>
            </UiButton>
          </div>
          {firstLineSummary && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]" style={{ color: 'var(--mo-fg-secondary)' }}>
              <span className="truncate">{firstLineSummary}</span>
              <button
                type="button"
                onClick={() => openWhatsNewModal({ updateInfo: info })}
                className="shrink-0 cursor-pointer font-medium hover:underline"
                style={{ color: 'var(--mo-tone-accent-fg)' }}
              >
                {t('whatsNew.viewNotesBtn')}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
