import { Globe, Monitor, Moon, Sun } from 'lucide-react';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import type { LocaleCode, ThemeMode } from '../lib/api';
import { UiSelect } from './ui';

export function ThemeLanguageControls({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, locales, t } = useI18n();
  const { mode, themeId, resolvedAppearance, setMode, setThemeId, presets } = useTheme();

  const cycleMode = () => {
    const next: ThemeMode = mode === 'dark' ? 'light' : mode === 'light' ? 'system' : 'dark';
    setMode(next);
  };

  return (
    <div className="flex items-center gap-1.5">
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

      <button
        type="button"
        onClick={cycleMode}
        className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs leading-none whitespace-nowrap"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
        title={`${t(`theme.${mode}`)} (${resolvedAppearance})`}
      >
        {mode === 'dark' ? (
          <Moon className="h-3.5 w-3.5 shrink-0 text-blue-400" />
        ) : mode === 'light' ? (
          <Sun className="h-3.5 w-3.5 shrink-0 text-amber-500" />
        ) : (
          <Monitor className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
        )}
        <span className="leading-none">{t(`theme.${mode}`)}</span>
      </button>

      {!compact && (
        <UiSelect
          variant="toolbar"
          align="right"
          minMenuWidth={196}
          ariaLabel="Theme Preset"
          value={themeId}
          onChange={setThemeId}
          options={presets.map((p) => ({ value: p.id, label: p.name }))}
        />
      )}
    </div>
  );
}
