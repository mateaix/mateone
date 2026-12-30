import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ThemeMode } from '../lib/api';
import { getConnectionConfig } from '../lib/connection';

export interface ThemeTokens {
  bgCanvas: string;
  bgSurface: string;
  bgElevated: string;
  bgHover: string;
  bgSidebar: string;
  fgPrimary: string;
  fgSecondary: string;
  fgMuted: string;
  borderDefault: string;
  borderFocus: string;
  accentPrimary: string;
  accentHover: string;
  codeBg: string;
  composerBg: string;
  composerBorder: string;
  composerBorderFocus: string;
  composerShadow: string;
  popoverShadow: string;
  pillBg: string;
  sendBg: string;
  sendFg: string;
  sendDisabledBg: string;
  sendDisabledFg: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  appearance: 'dark' | 'light';
  tokens: ThemeTokens;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'mateone-dark',
    name: 'MateOne Dark',
    appearance: 'dark',
    tokens: {
      bgCanvas: '#181817',
      bgSurface: '#1f1f1e',
      bgElevated: '#2c2c2a',
      bgHover: '#343432',
      bgSidebar: '#141413',
      fgPrimary: '#ececec',
      fgSecondary: '#b4b4b0',
      fgMuted: '#84847f',
      borderDefault: '#2e2e2c',
      borderFocus: '#d4d4d0',
      accentPrimary: '#3b82f6',
      accentHover: '#60a5fa',
      codeBg: '#131312',
      composerBg: '#252523',
      composerBorder: '#383835',
      composerBorderFocus: '#6e6e6a',
      composerShadow: '0 4px 24px rgba(0, 0, 0, 0.36)',
      popoverShadow: '0 8px 28px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.06)',
      pillBg: '#2f2f2d',
      sendBg: '#ffffff',
      sendFg: '#0d0d0d',
      sendDisabledBg: '#323230',
      sendDisabledFg: '#757570',
    },
  },
  {
    id: 'mateone-midnight-oled',
    name: 'MateOne Midnight OLED',
    appearance: 'dark',
    tokens: {
      bgCanvas: '#000000',
      bgSurface: '#0a0d12',
      bgElevated: '#131820',
      bgHover: '#151b24',
      bgSidebar: '#030508',
      fgPrimary: '#f0f6fc',
      fgSecondary: '#b1bac4',
      fgMuted: '#7d8590',
      borderDefault: '#232933',
      borderFocus: '#58a6ff',
      accentPrimary: '#3b82f6',
      accentHover: '#60a5fa',
      codeBg: '#05070a',
      composerBg: '#121212',
      composerBorder: '#262626',
      composerBorderFocus: '#525252',
      composerShadow: '0 4px 20px rgba(0, 0, 0, 0.5)',
      popoverShadow: '0 8px 28px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.08)',
      pillBg: '#1c1c1c',
      sendBg: '#ffffff',
      sendFg: '#000000',
      sendDisabledBg: '#222222',
      sendDisabledFg: '#666666',
    },
  },
  {
    id: 'mateone-high-contrast-dark',
    name: 'MateOne High Contrast Dark',
    appearance: 'dark',
    tokens: {
      bgCanvas: '#05070a',
      bgSurface: '#0f141c',
      bgElevated: '#1b222e',
      bgHover: '#242e3d',
      bgSidebar: '#000000',
      fgPrimary: '#ffffff',
      fgSecondary: '#e2e8f0',
      fgMuted: '#a0aec0',
      borderDefault: '#4a5568',
      borderFocus: '#63b3ed',
      accentPrimary: '#60a5fa',
      accentHover: '#93c5fd',
      codeBg: '#090d14',
      composerBg: '#141920',
      composerBorder: '#6e7681',
      composerBorderFocus: '#f0f6fc',
      composerShadow: 'none',
      popoverShadow: '0 0 0 1px #6e7681',
      pillBg: '#1f2630',
      sendBg: '#ffffff',
      sendFg: '#010409',
      sendDisabledBg: '#2b323c',
      sendDisabledFg: '#8b949e',
    },
  },
  {
    id: 'mateone-light',
    name: 'MateOne Light',
    appearance: 'light',
    tokens: {
      bgCanvas: '#f8f8f6',
      bgSurface: '#f4f4f2',
      bgElevated: '#efefed',
      bgHover: '#e8e8e5',
      bgSidebar: '#f4f4f2',
      fgPrimary: '#0d0d0d',
      fgSecondary: '#525252',
      fgMuted: '#8a8a86',
      borderDefault: '#ebebea',
      borderFocus: '#171717',
      accentPrimary: '#2656c9',
      accentHover: '#1e4499',
      codeBg: '#f5f5f3',
      composerBg: '#ffffff',
      composerBorder: '#e5e5e2',
      composerBorderFocus: '#a3a39e',
      composerShadow: '0 0 0 1px rgba(0, 0, 0, 0.03), 0 2px 10px rgba(0, 0, 0, 0.04), 0 8px 30px rgba(0, 0, 0, 0.03)',
      popoverShadow: '0 4px 16px rgba(0, 0, 0, 0.08), 0 12px 32px rgba(0, 0, 0, 0.06), 0 0 0 1px rgba(0, 0, 0, 0.04)',
      pillBg: '#f2f2f0',
      sendBg: '#171717',
      sendFg: '#ffffff',
      sendDisabledBg: '#e5e5e3',
      sendDisabledFg: '#a3a39e',
    },
  },
  {
    id: 'mateone-eyecare-green',
    name: 'MateOne 护眼绿 (Eye-Care)',
    appearance: 'light',
    tokens: {
      bgCanvas: '#e3efe0',
      bgSurface: '#d9e8d5',
      bgElevated: '#cfe2cb',
      bgHover: '#c4dac0',
      bgSidebar: '#d7e6d3',
      fgPrimary: '#1a2c1f',
      fgSecondary: '#3b5442',
      fgMuted: '#607a67',
      borderDefault: '#c3d6bf',
      borderFocus: '#2d7a4d',
      accentPrimary: '#2d7a4d',
      accentHover: '#23633e',
      codeBg: '#d8e7d4',
      composerBg: '#edf5ea',
      composerBorder: '#c2d6be',
      composerBorderFocus: '#6ca37f',
      composerShadow: '0 0 0 1px rgba(26, 44, 31, 0.04), 0 2px 10px rgba(26, 44, 31, 0.05), 0 8px 30px rgba(26, 44, 31, 0.03)',
      popoverShadow: '0 4px 16px rgba(26, 44, 31, 0.09), 0 12px 32px rgba(26, 44, 31, 0.07), 0 0 0 1px rgba(26, 44, 31, 0.05)',
      pillBg: '#d2e4ce',
      sendBg: '#235c3a',
      sendFg: '#ffffff',
      sendDisabledBg: '#c5d7c1',
      sendDisabledFg: '#7d9483',
    },
  },
];

interface ThemeContextValue {
  mode: ThemeMode;
  themeId: string;
  resolvedAppearance: 'dark' | 'light';
  setMode: (mode: ThemeMode) => void;
  setThemeId: (themeId: string) => void;
  presets: ThemePreset[];
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function detectSystemDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('mateone.themeMode') as ThemeMode | null;
      if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });

  const [themeId, setThemeIdState] = useState<string>(() => {
    try {
      return localStorage.getItem('mateone.themeId') || 'mateone-dark';
    } catch {
      return 'mateone-dark';
    }
  });

  const [systemDark, setSystemDark] = useState<boolean>(detectSystemDark);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  const resolvedAppearance: 'dark' | 'light' =
    mode === 'light' ? 'light' : mode === 'dark' ? 'dark' : systemDark ? 'dark' : 'light';

  const activePreset = useMemo(() => {
    return (
      THEME_PRESETS.find((t) => t.id === themeId && t.appearance === resolvedAppearance) ??
      THEME_PRESETS.find((t) => t.appearance === resolvedAppearance) ??
      THEME_PRESETS[0]
    );
  }, [themeId, resolvedAppearance]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedAppearance);
    root.setAttribute('data-theme-id', activePreset.id);
    root.style.colorScheme = resolvedAppearance;
    const t = activePreset.tokens;
    root.style.setProperty('--mo-bg-canvas', t.bgCanvas);
    root.style.setProperty('--mo-bg-surface', t.bgSurface);
    root.style.setProperty('--mo-bg-elevated', t.bgElevated);
    root.style.setProperty('--mo-bg-hover', t.bgHover);
    root.style.setProperty('--mo-bg-sidebar', t.bgSidebar);
    root.style.setProperty('--mo-fg-primary', t.fgPrimary);
    root.style.setProperty('--mo-fg-secondary', t.fgSecondary);
    root.style.setProperty('--mo-fg-muted', t.fgMuted);
    root.style.setProperty('--mo-border-default', t.borderDefault);
    root.style.setProperty('--mo-border-focus', t.borderFocus);
    root.style.setProperty('--mo-accent-primary', t.accentPrimary);
    root.style.setProperty('--mo-accent-hover', t.accentHover);
    root.style.setProperty('--mo-code-bg', t.codeBg);
    root.style.setProperty('--mo-composer-bg', t.composerBg);
    root.style.setProperty('--mo-composer-border', t.composerBorder);
    root.style.setProperty('--mo-composer-border-focus', t.composerBorderFocus);
    root.style.setProperty('--mo-composer-shadow', t.composerShadow);
    root.style.setProperty('--mo-popover-shadow', t.popoverShadow);
    root.style.setProperty('--mo-pill-bg', t.pillBg);
    root.style.setProperty('--mo-send-bg', t.sendBg);
    root.style.setProperty('--mo-send-fg', t.sendFg);
    root.style.setProperty('--mo-send-disabled-bg', t.sendDisabledBg);
    root.style.setProperty('--mo-send-disabled-fg', t.sendDisabledFg);
  }, [activePreset, resolvedAppearance]);

  const persistThemeToRuntime = useCallback((payload: { themeMode?: ThemeMode; themeId?: string }) => {
    try {
      const base = getConnectionConfig().localRuntimeUrl.replace(/\/+$/, '');
      void fetch(`${base}/v1/local-store/appearance`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => undefined);
    } catch {
      // ignore offline
    }
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      localStorage.setItem('mateone.themeMode', next);
    } catch {
      // ignore
    }
    persistThemeToRuntime({ themeMode: next });
  }, [persistThemeToRuntime]);

  const setThemeId = useCallback((next: string) => {
    setThemeIdState(next);
    const preset = THEME_PRESETS.find((t) => t.id === next);
    if (preset) {
      setModeState(preset.appearance);
      try {
        localStorage.setItem('mateone.themeMode', preset.appearance);
      } catch {
        // ignore
      }
      persistThemeToRuntime({ themeMode: preset.appearance, themeId: next });
    } else {
      persistThemeToRuntime({ themeId: next });
    }
    try {
      localStorage.setItem('mateone.themeId', next);
    } catch {
      // ignore
    }
  }, [persistThemeToRuntime]);

  const value = useMemo(
    () => ({
      mode,
      themeId: activePreset.id,
      resolvedAppearance,
      setMode,
      setThemeId,
      presets: THEME_PRESETS,
    }),
    [mode, activePreset.id, resolvedAppearance, setMode, setThemeId],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
