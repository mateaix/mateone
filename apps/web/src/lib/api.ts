import { getConnectionConfig, isLoopbackUrl, normalizeEndpointUrl, resolveBackendUrl } from './connection';
import { handleLocalOfflineApiRequest, shouldUseLocalWorkspaceStore } from './localWorkspaceStore';

export interface ApiEnvelope<T> {
  success: boolean;
  code: string;
  message: string;
  data: T;
  timestamp: number;
}

export interface DeviceInfo {
  id: string;
  deviceName: string;
  platform: string;
  appVersion: string;
  online: boolean;
}

export interface AccountProfile {
  id: string;
  username: string;
  email: string | null;
  displayName: string;
  region: string;
  locale: string;
  themeMode: string;
  themeId: string;
  skipLoginLocal: boolean;
  role: string;
  devices: DeviceInfo[];
}

export interface AuthTokensResult {
  accessToken: string;
  refreshToken: string;
  profile: AccountProfile;
}

export interface BackendHealthProbe {
  ok: boolean;
  latencyMs: number;
  url: string;
  service?: string;
  version?: string;
  stack?: string;
  database?: string;
  deploymentMode?: string;
  rustBridgeHealthy?: boolean;
  error?: string;
}

export type LocaleCode = 'en' | 'zh-CN' | 'ja' | 'es' | 'ko';
export type ThemeMode = 'system' | 'light' | 'dark';

let currentLocale: LocaleCode = 'en';

export function setApiLocale(locale: LocaleCode): void {
  currentLocale = locale;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem('mateone.accessToken');
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem('mateone.accessToken', token);
    } else {
      localStorage.removeItem('mateone.accessToken');
    }
  } catch {
    // ignore storage errors in restricted sandboxes
  }
}

export function getStoredRefreshToken(): string | null {
  try {
    return localStorage.getItem('mateone.refreshToken');
  } catch {
    return null;
  }
}

export function setStoredRefreshToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem('mateone.refreshToken', token);
    } else {
      localStorage.removeItem('mateone.refreshToken');
    }
  } catch {
    // ignore storage errors in restricted sandboxes
  }
}

export function clearStoredAuthTokens(): void {
  setStoredToken(null);
  setStoredRefreshToken(null);
}

export async function logoutSession(allSessions = false): Promise<void> {
  const token = getStoredToken();
  const refreshToken = getStoredRefreshToken();
  try {
    if (token && !shouldUseLocalWorkspaceStore()) {
      await fetch(resolveApiUrl('/api/v1/auth/logout'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept-Language': currentLocale,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ refreshToken, allSessions }),
      });
    }
  } catch {
    // Best-effort server revocation; always clear local tokens
  } finally {
    clearStoredAuthTokens();
  }
}

export function resolveApiUrl(path: string): string {
  return resolveBackendUrl(path);
}

let refreshInFlight: Promise<string | null> | null = null;
let tokenRefreshInFlight: Promise<string | null> | null = null;

export async function tryRefreshAccessToken(): Promise<string | null> {
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return null;
  if (tokenRefreshInFlight) {
    return tokenRefreshInFlight;
  }
  tokenRefreshInFlight = (async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/v1/auth/refresh'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept-Language': currentLocale,
        },
        body: JSON.stringify({ refreshToken }),
      });
      if (res.status === 401 || res.status === 403) {
        setStoredRefreshToken(null);
        return null;
      }
      if (!res.ok) return null;
      const envelope = (await res.json()) as ApiEnvelope<AuthTokensResult>;
      const accessToken = envelope.data?.accessToken;
      if (!envelope.success || !accessToken) return null;
      setStoredToken(accessToken);
      if (envelope.data?.refreshToken) {
        setStoredRefreshToken(envelope.data.refreshToken);
      }
      if (typeof window !== 'undefined' && envelope.data?.profile) {
        window.dispatchEvent(
          new CustomEvent('mateone:auth-refreshed', { detail: envelope.data.profile }),
        );
      }
      return accessToken;
    } catch {
      return null;
    } finally {
      tokenRefreshInFlight = null;
    }
  })();
  return tokenRefreshInFlight;
}

async function trySilentLocalSkipRefresh(): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }
  refreshInFlight = (async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/v1/auth/local-skip'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept-Language': currentLocale,
        },
        body: JSON.stringify({
          deviceName: 'Desktop Workstation',
          platform: 'desktop',
        }),
      });
      if (!res.ok) return null;
      const envelope = (await res.json()) as ApiEnvelope<AuthTokensResult>;
      const accessToken = envelope.data?.accessToken;
      if (!envelope.success || !accessToken) return null;
      setStoredToken(accessToken);
      if (envelope.data?.refreshToken) {
        setStoredRefreshToken(envelope.data.refreshToken);
      }
      if (typeof window !== 'undefined' && envelope.data?.profile) {
        window.dispatchEvent(
          new CustomEvent('mateone:auth-refreshed', { detail: envelope.data.profile }),
        );
      }
      return accessToken;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export function isLocalOnlyMcpRuntimePath(rawPath: string): boolean {
  const pathOnly = rawPath.split('?')[0];
  if (
    pathOnly === '/api/v1/mcp/discover-local' ||
    pathOnly === '/api/v1/mcp/duplicates' ||
    pathOnly === '/api/v1/mcp/import-local'
  ) {
    return true;
  }
  return /^\/api\/v1\/mcp\/servers\/[^/]+\/(?:test|call)$/.test(pathOnly);
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  retried = false,
): Promise<T> {
  const bypassOfflinePaths =
    path.startsWith('/api/v1/auth/login') ||
    path.startsWith('/api/v1/auth/register') ||
    path.startsWith('/api/v1/auth/local-skip') ||
    path.startsWith('/api/v1/health');
  if (
    (shouldUseLocalWorkspaceStore() && !bypassOfflinePaths && path.startsWith('/api/')) ||
    isLocalOnlyMcpRuntimePath(path)
  ) {
    return handleLocalOfflineApiRequest<T>(path, options);
  }

  const token = getStoredToken();
  const headers = new Headers(options.headers);
  headers.set('Accept-Language', currentLocale);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const method = (options.method ?? 'GET').toUpperCase();
  const isIdempotentGet = method === 'GET' && !options.signal;

  const performFetch = async (): Promise<Response> => {
    if (!isIdempotentGet) {
      return fetch(resolveApiUrl(path), { ...options, headers });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      return await fetch(resolveApiUrl(path), {
        ...options,
        headers,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let res: Response;
  try {
    res = await performFetch();
    if (isIdempotentGet && !retried && (res.status === 502 || res.status === 503 || res.status === 504)) {
      await new Promise((r) => setTimeout(r, 300));
      res = await performFetch();
    }
  } catch (err) {
    if (isIdempotentGet && !retried) {
      await new Promise((r) => setTimeout(r, 300));
      res = await performFetch();
    } else {
      throw err;
    }
  }

  if (res.status === 401 && !retried && !path.startsWith('/api/v1/auth/')) {
    const refreshedToken = await tryRefreshAccessToken();
    if (refreshedToken) {
      const retryHeaders = new Headers(options.headers);
      retryHeaders.delete('Authorization');
      return apiRequest<T>(path, { ...options, headers: retryHeaders }, true);
    }
    setStoredToken(null);
    const cfg = getConnectionConfig();
    if (cfg.mode !== 'backend' && isLoopbackUrl(cfg.backendUrl)) {
      const freshToken = await trySilentLocalSkipRefresh();
      if (freshToken) {
        const retryHeaders = new Headers(options.headers);
        retryHeaders.delete('Authorization');
        return apiRequest<T>(path, { ...options, headers: retryHeaders }, true);
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('mateone:auth-expired'));
    }
  }

  const rawText = await res.text();
  let json: ApiEnvelope<T> | null = null;
  if (rawText.trim()) {
    try {
      json = JSON.parse(rawText) as ApiEnvelope<T>;
    } catch {
      const looksHtml = rawText.trimStart().startsWith('<');
      throw new Error(
        looksHtml
          ? `Backend unavailable at ${path} (received HTML instead of JSON)`
          : res.ok
            ? `Invalid JSON response from ${path}`
            : `HTTP ${res.status}: ${rawText.slice(0, 180)}`,
      );
    }
  }
  if (!res.ok || !json || !json.success) {
    throw new Error(json?.message || `Request failed (${res.status})`);
  }
  return json.data;
}

export async function probeBackendHealth(targetBaseUrl?: string): Promise<BackendHealthProbe> {
  const base =
    targetBaseUrl !== undefined ? normalizeEndpointUrl(targetBaseUrl) : '';
  const url =
    targetBaseUrl !== undefined
      ? resolveBackendUrl('/api/v1/health', base)
      : resolveApiUrl('/api/v1/health');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { 'Accept-Language': currentLocale },
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    if (!res.ok) {
      return { ok: false, latencyMs, url, error: `HTTP ${res.status}` };
    }
    const env = (await res.json()) as ApiEnvelope<{
      service?: string;
      version?: string;
      stack?: string;
      database?: string;
      deploymentMode?: string;
      rustBridgeHealthy?: boolean;
    }>;
    if (!env.success || !env.data) {
      return { ok: false, latencyMs, url, error: env.message || 'Invalid health payload' };
    }
    return {
      ok: true,
      latencyMs,
      url,
      service: env.data.service,
      version: env.data.version,
      stack: env.data.stack,
      database: env.data.database,
      deploymentMode: env.data.deploymentMode || 'all-in-one',
      rustBridgeHealthy: env.data.rustBridgeHealthy,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const rawMsg = err instanceof Error ? err.message : 'Network error';
    const isAbort =
      controller.signal.aborted ||
      (err instanceof Error && err.name === 'AbortError') ||
      /abort/i.test(rawMsg);
    return {
      ok: false,
      latencyMs,
      url,
      error: isAbort
        ? `Connection timed out (${url}) — verify backend is running and localhost is bypassed by system proxy`
        : rawMsg,
    };
  } finally {
    clearTimeout(timer);
  }
}
