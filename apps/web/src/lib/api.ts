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

export type LocaleCode = 'en' | 'zh-CN' | 'ja' | 'es';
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

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  headers.set('Accept-Language', currentLocale);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...options, headers });
  const json = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || !json.success) {
    throw new Error(json.message || `Request failed (${res.status})`);
  }
  return json.data;
}
