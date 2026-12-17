import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { apiRequest, setApiLocale, type LocaleCode } from '../lib/api';
import { getConnectionConfig } from '../lib/connection';
import {
  interpolate,
  LOCALE_BUNDLES,
  normalizeSupportedLocale,
  SUPPORTED_LOCALES,
  translate,
  type Dictionary,
  type I18nParams,
  type LocaleOption,
} from './translate';

export {
  normalizeSupportedLocale,
  SUPPORTED_LOCALES,
  translate,
  type I18nParams,
  type LocaleOption,
};

interface I18nContextValue {
  locale: LocaleCode;
  setLocale: (next: LocaleCode) => void;
  t: (key: string, params?: I18nParams) => string;
  locales: LocaleOption[];
}

const I18nContext = createContext<I18nContextValue | null>(null);

interface LocalRuntimeAppearancePayload {
  locale?: string | null;
  themeMode?: string | null;
  themeId?: string | null;
  updatedAt?: number;
}

function runtimeAppearanceUrl(): string {
  const base = getConnectionConfig().localRuntimeUrl.replace(/\/+$/, '');
  return `${base}/v1/local-store/appearance`;
}

async function fetchLocalRuntimeAppearance(): Promise<LocalRuntimeAppearancePayload | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1500);
    const res = await fetch(runtimeAppearanceUrl(), { signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as LocalRuntimeAppearancePayload;
  } catch {
    return null;
  }
}

function persistLocaleToLocalRuntime(next: LocaleCode): void {
  try {
    void fetch(runtimeAppearanceUrl(), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: next }),
    }).catch(() => undefined);
  } catch {
    // ignore offline errors
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<LocaleCode>(() => {
    try {
      const saved = normalizeSupportedLocale(localStorage.getItem('mateone.locale'));
      if (saved) return saved;
    } catch {
      // default to English primary
    }
    return 'en';
  });
  const latestLocaleRef = useRef<LocaleCode>(locale);
  latestLocaleRef.current = locale;

  const [remoteMessages, setRemoteMessages] = useState<Dictionary>({});
  const setLocale = useCallback((next: LocaleCode) => {
    latestLocaleRef.current = next;
    setLocaleState(next);
    setApiLocale(next);
    document.documentElement.lang = next;
    try {
      localStorage.setItem('mateone.locale', next);
      localStorage.setItem('mateone.localeUpdatedAt', String(Date.now()));
    } catch {
      // ignore
    }
    persistLocaleToLocalRuntime(next);
    void apiRequest('/api/v1/appearance/preferences', {
      method: 'PUT',
      body: JSON.stringify({ locale: next }),
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== 'mateone.locale') return;
      const synced = normalizeSupportedLocale(ev.newValue);
      if (synced && synced !== latestLocaleRef.current) {
        setLocaleState(synced);
      }
    };
    window.addEventListener('storage', onStorage);

    let cancelled = false;
    void (async () => {
      let localTs = 0;
      let hasLocal = false;
      try {
        hasLocal = Boolean(normalizeSupportedLocale(localStorage.getItem('mateone.locale')));
        localTs = Number(localStorage.getItem('mateone.localeUpdatedAt') || '0') || 0;
      } catch {
        // ignore
      }

      const runtimePrefs = await fetchLocalRuntimeAppearance();
      if (cancelled) return;
      const runtimeLocale = normalizeSupportedLocale(runtimePrefs?.locale);
      const runtimeTs = typeof runtimePrefs?.updatedAt === 'number' ? runtimePrefs.updatedAt : 0;

      if (runtimeLocale && (!hasLocal || runtimeTs > localTs)) {
        if (runtimeLocale !== latestLocaleRef.current) {
          setLocaleState(runtimeLocale);
        }
        try {
          localStorage.setItem('mateone.locale', runtimeLocale);
          localStorage.setItem('mateone.localeUpdatedAt', String(runtimeTs || Date.now()));
        } catch {
          // ignore
        }
        return;
      }

      if (!runtimeLocale && hasLocal) {
        persistLocaleToLocalRuntime(latestLocaleRef.current);
        return;
      }

      if (!runtimeLocale && !hasLocal) {
        try {
          const remote = await apiRequest<{ locale?: string }>('/api/v1/appearance/preferences');
          if (cancelled) return;
          const backendLocale = normalizeSupportedLocale(remote?.locale);
          if (backendLocale && backendLocale !== latestLocaleRef.current) {
            setLocaleState(backendLocale);
            try {
              localStorage.setItem('mateone.locale', backendLocale);
              localStorage.setItem('mateone.localeUpdatedAt', String(Date.now()));
            } catch {
              // ignore
            }
          }
        } catch {
          // offline / unauthenticated fallback keeps local state
        }
      }
    })();

    return () => {
      cancelled = true;
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    setApiLocale(locale);
    document.documentElement.lang = locale;
    apiRequest<{ messages: Dictionary }>(`/api/v1/i18n/messages?locale=${encodeURIComponent(locale)}`)
      .then((res) => setRemoteMessages(res.messages || {}))
      .catch(() => {
        // Offline / pre-backend fallback uses built-in dictionary cleanly
      });
  }, [locale]);

  const t = useCallback(
    (key: string, params?: I18nParams) => {
      const raw =
        LOCALE_BUNDLES[locale]?.[key] ??
        remoteMessages[key] ??
        LOCALE_BUNDLES.en[key] ??
        key;
      return interpolate(raw, params);
    },
    [locale, remoteMessages],
  );

  const value = useMemo(
    () => ({ locale, setLocale, t, locales: SUPPORTED_LOCALES }),
    [locale, setLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
