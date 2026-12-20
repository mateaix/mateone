import { Globe, Moon, Sun } from 'lucide-react';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import type { LocaleCode } from '../lib/api';
import { AppearanceTuningPopover } from './AppearanceTuningPopover';
import { UiSelect } from './ui';

export function ThemeLanguageControls({
  variant = 'icon',
}: {
  variant?: 'icon' | 'auth';
}) {
  const { locale, setLocale, locales, t } = useI18n();
  const { resolvedAppearance, setMode } = useTheme();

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
