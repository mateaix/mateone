import { Globe, Monitor, Moon, Sun } from 'lucide-react';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import type { LocaleCode, ThemeMode } from '../lib/api';

export function ThemeLanguageControls({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, locales, t } = useI18n();
  const { mode, themeId, resolvedAppearance, setMode, setThemeId, presets } = useTheme();

  const cycleMode = () => {
    const next: ThemeMode = mode === 'dark' ? 'light' : mode === 'light' ? 'system' : 'dark';
    setMode(next);
  };

  return (
    <div className="flex items-center gap-1.5">
      <div
        className="mo-hover flex h-7 items-center gap-1.5 rounded-lg border px-2 text-xs whitespace-nowrap"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-secondary)',
        }}
      >
        <Globe className="h-3.5 w-3.5 shrink-0" />
        <select
          aria-label="Language"
          value={locale}
          onChange={(e) => setLocale(e.target.value as LocaleCode)}
          className="h-full cursor-pointer bg-transparent text-xs outline-none"
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          {locales.map((l) => (
            <option key={l.code} value={l.code} style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
              {l.displayName}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        onClick={cycleMode}
        className="mo-hover flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs whitespace-nowrap"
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
        <span>{t(`theme.${mode}`)}</span>
      </button>

      {!compact && (
        <select
          aria-label="Theme Preset"
          value={themeId}
          onChange={(e) => setThemeId(e.target.value)}
          className="mo-hover h-7 cursor-pointer rounded-lg border px-2 text-xs outline-none whitespace-nowrap"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          {presets.map((p) => (
            <option key={p.id} value={p.id} style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
              {p.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
