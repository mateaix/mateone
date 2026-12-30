import { useEffect, useState } from 'react';
import { ArrowUp, Globe, Moon, Sun } from 'lucide-react';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import type { LocaleCode } from '../lib/api';
import type { DesktopAppUpdateInfo } from '../lib/localRuntime';
import {
  getCachedDesktopUpdateInfo,
  openWhatsNewModal,
  UPDATE_STATUS_CHANGED_EVENT,
} from '../features/updates/releaseNotesData';
import { AppearanceTuningPopover } from './AppearanceTuningPopover';
import { UiSelect } from './ui';

export function ThemeLanguageControls({
  variant = 'icon',
}: {
  variant?: 'icon' | 'auth';
}) {
  const { locale, setLocale, locales, t } = useI18n();
  const { resolvedAppearance, setMode } = useTheme();
  const [updateInfo, setUpdateInfo] = useState<DesktopAppUpdateInfo | null>(() =>
    getCachedDesktopUpdateInfo(),
  );

  useEffect(() => {
    const onUpdate = (ev: Event) => {
      setUpdateInfo((ev as CustomEvent<DesktopAppUpdateInfo | null>).detail ?? null);
    };
    window.addEventListener(UPDATE_STATUS_CHANGED_EVENT, onUpdate);
    return () => window.removeEventListener(UPDATE_STATUS_CHANGED_EVENT, onUpdate);
  }, []);

  const toggleLightDark = () => {
    setMode(resolvedAppearance === 'dark' ? 'light' : 'dark');
  };

  return (
    <div className="flex items-center gap-1.5">
      {variant === 'auth' && (
        <UiSelect
          variant="toolbar"
          align="right"
          minMenuWidth={136}
          ariaLabel="Language"
          leadingIcon={<Globe className="h-3.5 w-3.5 shrink-0 opacity-75" />}
          value={locale}
          onChange={(next) => setLocale(next as LocaleCode)}
          options={locales.map((l) => ({ value: l.code, label: l.displayName }))}
        />
      )}

      {variant === 'icon' && updateInfo?.updateAvailable && (
        <button
          type="button"
          data-testid="topbar-update-pill"
          onClick={() => openWhatsNewModal({ updateInfo })}
          className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium transition-opacity hover:opacity-90"
          style={{
            backgroundColor: 'var(--mo-tone-accent-bg)',
            borderColor: 'var(--mo-tone-accent-border)',
            color: 'var(--mo-tone-accent-fg)',
          }}
          title={updateInfo.latestVersion ? `v${updateInfo.latestVersion}` : t('whatsNew.updatePill')}
        >
          <ArrowUp className="h-3 w-3 shrink-0" />
          <span>{t('whatsNew.updatePill')}</span>
        </button>
      )}

      {variant === 'icon' && <AppearanceTuningPopover />}

      <button
        type="button"
        onClick={toggleLightDark}
        className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors"
        style={{ color: 'var(--mo-fg-muted)' }}
        title={t('theme.quickToggle')}
        aria-label={t('theme.quickToggle')}
      >
        {resolvedAppearance === 'dark' ? (
          <Sun className="h-3.5 w-3.5" />
        ) : (
          <Moon className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  );
}
