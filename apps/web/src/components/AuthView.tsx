import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Laptop,
  Server,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../i18n';
import {
  apiRequest,
  probeBackendHealth,
  setStoredRefreshToken,
  setStoredToken,
  type AccountProfile,
  type AuthTokensResult,
  type BackendHealthProbe,
} from '../lib/api';
import {
  getConnectionConfig,
  isTauriDesktop,
  normalizeEndpointUrl,
  saveConnectionConfig,
} from '../lib/connection';
import { UiButton, UiInput } from './ui';
import { DesktopWindowControls } from './DesktopWindowControls';
import { ThemeLanguageControls } from './ThemeLanguageControls';
import { useDesktopChrome } from '../lib/desktopChrome';

interface AuthViewProps {
  onAuthenticated: (profile: AccountProfile) => void;
}

const SUPPORTED_LOCALES = ['en', 'zh-CN', 'ja', 'es', 'ko'] as const;

export function detectPreferredLocale(
  savedLocale?: string | null,
  browserLanguage?: string | null,
): string {
  const saved = savedLocale?.trim();
  if (saved && (SUPPORTED_LOCALES as readonly string[]).includes(saved)) {
    return saved;
  }
  const lang = (
    browserLanguage ?? (typeof navigator !== 'undefined' ? navigator.language : '')
  )
    .trim()
    .toLowerCase();
  if (lang.startsWith('zh')) return 'zh-CN';
  if (lang.startsWith('ja')) return 'ja';
  if (lang.startsWith('es')) return 'es';
  if (lang.startsWith('ko')) return 'ko';
  return 'en';
}

export function buildLocalOfflineProfile(displayName = 'Local Mode (Offline)'): AccountProfile {
  let savedLocale: string | null = null;
  let savedMode: 'dark' | 'light' | 'system' = 'system';
  let savedThemeId = 'mateone-light';
  try {
    savedLocale = localStorage.getItem('mateone.locale');
    const mode = localStorage.getItem('mateone.themeMode');
    if (mode === 'dark' || mode === 'light' || mode === 'system') savedMode = mode;
    const tid = localStorage.getItem('mateone.themeId');
    if (tid) savedThemeId = tid;
  } catch {
    // ignore storage errors
  }
  const resolvedLocale = detectPreferredLocale(savedLocale);
  return {
    id: 'local-offline',
    username: 'local',
    email: null,
    displayName,
    region: 'local',
    locale: resolvedLocale,
    themeMode: savedMode,
    themeId: savedThemeId,
    skipLoginLocal: true,
    role: 'local',
    devices: [
      {
        id: 'local-workstation',
        deviceName: 'Local Desktop',
        platform: typeof navigator !== 'undefined' ? navigator.platform : 'desktop',
        appVersion: '0.3.4-SNAPSHOT',
        online: true,
      },
    ],
  };
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const { t } = useI18n();
  const chrome = useDesktopChrome();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const resolveInitialBackendUrl = () => {
    const saved = getConnectionConfig().backendUrl;
    if (saved) return saved;
    return isTauriDesktop() ? 'http://127.0.0.1:18080' : '';
  };

  const [connOpen, setConnOpen] = useState(false);
  const [backendUrlInput, setBackendUrlInput] = useState(resolveInitialBackendUrl);
  const [backendProbe, setBackendProbe] = useState<BackendHealthProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const [localRuntimeOk, setLocalRuntimeOk] = useState(false);

  const checkBackend = async (urlOverride?: string) => {
    setProbing(true);
    const res = await probeBackendHealth(urlOverride !== undefined ? urlOverride : backendUrlInput);
    setBackendProbe(res);
    setProbing(false);
    return res;
  };

  useEffect(() => {
    void checkBackend(resolveInitialBackendUrl());
    const runtimeUrl = getConnectionConfig().localRuntimeUrl;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1500);
    fetch(`${runtimeUrl}/health`, { method: 'GET', signal: ctrl.signal })
      .then((r) => {
        if (r.ok) setLocalRuntimeOk(true);
      })
      .catch(() => {})
      .finally(() => window.clearTimeout(timer));
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, []);

  const handleApplyServer = async () => {
    setError(null);
    const clean = normalizeEndpointUrl(backendUrlInput);
    saveConnectionConfig({ backendUrl: clean });
    const res = await checkBackend(clean);
    if (res.ok && getConnectionConfig().mode === 'local') {
      saveConnectionConfig({ backendUrl: clean, mode: 'hybrid' });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanUrl = normalizeEndpointUrl(backendUrlInput);
    if (isTauriDesktop() && !cleanUrl) {
      setConnOpen(true);
      setError('Please configure the remote Java backend URL (e.g., http://127.0.0.1:18080) first.');
      return;
    }
    setBusy(true);
    try {
      const currentMode = getConnectionConfig().mode;
      saveConnectionConfig({
        backendUrl: cleanUrl,
        ...(currentMode === 'local' ? { mode: 'hybrid' } : {}),
      });
      const path = mode === 'login' ? '/api/v1/auth/login' : '/api/v1/auth/register';
      const body =
        mode === 'login'
          ? { username, password }
          : { username, email: email || null, displayName: displayName || username, password };
      const res = await apiRequest<AuthTokensResult>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setStoredToken(res.accessToken);
      setStoredRefreshToken(res.refreshToken ?? null);
      onAuthenticated(res.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleLocalSkip = async () => {
    setError(null);
    setBusy(true);
    try {
      saveConnectionConfig({ backendUrl: normalizeEndpointUrl(backendUrlInput) });
      const res = await apiRequest<AuthTokensResult>('/api/v1/auth/local-skip', {
        method: 'POST',
        body: JSON.stringify({
          deviceName: 'Desktop Workstation',
          platform: 'desktop',
        }),
      });
      setStoredToken(res.accessToken);
      setStoredRefreshToken(res.refreshToken ?? null);
      onAuthenticated(res.profile);
    } catch {
      // Allow true offline local desktop mode when remote Java backend is unreachable
      saveConnectionConfig({ mode: 'local' });
      onAuthenticated(buildLocalOfflineProfile(t('auth.localOfflineTitle')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`flex min-h-screen flex-col items-center justify-center px-4 ${
        chrome.isDesktop ? 'pb-8 pt-14' : 'py-8'
      }`}
      style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
    >
      {chrome.isDesktop && (
        <div
          data-tauri-drag-region={chrome.dragRegion}
          className={`fixed inset-x-0 top-0 z-30 flex h-12 items-center justify-end ${
            chrome.platform === 'windows' ? 'pr-0' : 'pr-3'
          }`}
        >
          <DesktopWindowControls chrome={chrome} edgeBleed={false} />
        </div>
      )}
      <div className="mb-6 flex w-full max-w-md justify-end">
        <ThemeLanguageControls variant="auth" />
      </div>

      <div
        className="w-full max-w-md rounded-2xl border p-8 shadow-lg"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="mb-6 flex items-center gap-3">
          <img src="/logo.svg" alt="" className="h-11 w-11 shrink-0" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{t('app.title')}</h1>
            <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('app.tagline')}
            </p>
          </div>
        </div>

        <div
          className="mb-5 grid grid-cols-2 rounded-lg border p-1 text-xs font-medium"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setShowPassword(false);
            }}
            className="cursor-pointer rounded-md py-1.5 transition-colors"
            style={{
              backgroundColor: mode === 'login' ? 'var(--mo-bg-elevated)' : 'transparent',
              color: mode === 'login' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
            }}
          >
            {t('auth.signIn')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
              setShowPassword(false);
            }}
            className="cursor-pointer rounded-md py-1.5 transition-colors"
            style={{
              backgroundColor: mode === 'register' ? 'var(--mo-bg-elevated)' : 'transparent',
              color: mode === 'register' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
            }}
          >
            {t('auth.register')}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('auth.username')}
            </label>
            <UiInput
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>

          {mode === 'register' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('auth.email')}
                </label>
                <UiInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('auth.displayName')}
                </label>
                <UiInput value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('auth.password')}
            </label>
            <div className="relative">
              <UiInput
                required
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ paddingRight: '2.5rem' }}
              />
              <button
                type="button"
                data-testid="auth-toggle-password"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                title={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                className="mo-hover absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md transition-colors"
                style={{ color: showPassword ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)' }}
              >
                {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              className="space-y-1.5 rounded-lg border px-3 py-2 text-xs"
              style={{
                borderColor: 'rgba(185, 74, 72, 0.35)',
                backgroundColor: 'rgba(185, 74, 72, 0.08)',
                color: '#b44846',
              }}
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
              {mode === 'login' && (
                <div className="pl-5 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('auth.noAccountHint')}{' '}
                  <button
                    type="button"
                    data-testid="auth-switch-register-hint"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                      setShowPassword(false);
                    }}
                    className="cursor-pointer font-medium underline underline-offset-2"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  >
                    {t('auth.createAccountNow')}
                  </button>
                  {t('auth.orSkipLogin')}
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Sparkles className="h-4 w-4" />
            <span>{mode === 'login' ? t('auth.signIn') : t('auth.register')}</span>
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1" style={{ backgroundColor: 'var(--mo-border-default)' }} />
          <span className="text-[11px] uppercase" style={{ color: 'var(--mo-fg-muted)' }}>
            OR
          </span>
          <div className="h-px flex-1" style={{ backgroundColor: 'var(--mo-border-default)' }} />
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={handleLocalSkip}
          className="mo-hover flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border py-2.5 text-xs font-medium transition-colors"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor:
              !backendProbe?.ok && localRuntimeOk ? '#5b8c78' : 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <Laptop className="h-4 w-4" />
          <span>{t('auth.skipLogin')}</span>
          {localRuntimeOk && (
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: '#5b8c78' }}
              title="Local Rust Runtime (:8082) online"
            />
          )}
        </button>

        {/* Remote Java Backend Connection Panel */}
        <div
          className="mt-4 rounded-xl border text-xs"
          style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
        >
          <button
            type="button"
            onClick={() => setConnOpen((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left"
          >
            <span className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {connOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              <Server className="h-3.5 w-3.5" />
              <span>{t('settings.remoteBackendTitle')}</span>
            </span>
            <span
              data-testid="auth-backend-status"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: probing ? '#b7863b' : backendProbe?.ok ? '#5b8c78' : '#b55d5d',
                }}
              />
              {backendProbe?.ok ? `${backendProbe.latencyMs} ms` : t('settings.offlineStatus')}
            </span>
          </button>

          {connOpen && (
            <div
              className="space-y-2 border-t px-3 pb-3 pt-2.5"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex gap-2">
                <UiInput
                  value={backendUrlInput}
                  onChange={(e) => setBackendUrlInput(e.target.value)}
                  placeholder="https://api.mate.vip (empty = proxy)"
                  className="flex-1 font-mono"
                />
                <UiButton variant="secondary" size="md" disabled={probing} onClick={() => void handleApplyServer()}>
                  {t('settings.testConnectionBtn')}
                </UiButton>
              </div>
              {backendProbe && (
                <div
                  className="text-[10px]"
                  style={{ color: backendProbe.ok ? 'var(--mo-fg-secondary)' : '#b55d5d' }}
                >
                  {backendProbe.ok
                    ? `${backendProbe.service || 'Java'} (${backendProbe.deploymentMode || 'all-in-one'}) · ${backendProbe.latencyMs} ms`
                    : `${backendProbe.error || 'Unreachable'} — ${t('auth.offlineFallbackHint')}`}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
