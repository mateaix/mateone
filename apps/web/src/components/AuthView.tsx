import { useState, type FormEvent } from 'react';
import { Bot, Laptop, Sparkles } from 'lucide-react';
import { useI18n } from '../i18n';
import { apiRequest, setStoredToken, type AccountProfile, type AuthTokensResult } from '../lib/api';
import { ThemeLanguageControls } from './ThemeLanguageControls';

interface AuthViewProps {
  onAuthenticated: (profile: AccountProfile) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const { t, locale } = useI18n();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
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
      onAuthenticated(res.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const handleLocalSkip = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<AuthTokensResult>('/api/v1/auth/local-skip', {
        method: 'POST',
        body: JSON.stringify({
          deviceName: 'Web Workstation',
          platform: 'web',
        }),
      });
      setStoredToken(res.accessToken);
      onAuthenticated(res.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Local mode unavailable');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center px-4 py-8"
      style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
    >
      <div className="mb-6 flex w-full max-w-md justify-end">
        <ThemeLanguageControls />
      </div>

      <div
        className="w-full max-w-md rounded-2xl border p-8 shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="mb-6 flex items-center gap-3">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--mo-accent-primary)', color: '#ffffff' }}
          >
            <Bot className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{t('app.title')}</h1>
            <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('app.tagline')} · {locale.toUpperCase()}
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
            onClick={() => setMode('login')}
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
            onClick={() => setMode('register')}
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
            <input
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
          </div>

          {mode === 'register' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('auth.email')}
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('auth.displayName')}
                </label>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('auth.password')}
            </label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium text-white transition-opacity disabled:opacity-60"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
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
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border py-2.5 text-xs font-medium transition-colors"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <Laptop className="h-4 w-4" />
          <span>{t('auth.skipLogin')}</span>
        </button>
      </div>
    </div>
  );
}
