import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiRequest,
  clearStoredAuthTokens,
  getStoredRefreshToken,
  getStoredToken,
  setStoredRefreshToken,
  setStoredToken,
} from '../lib/api';
import { saveConnectionConfig } from '../lib/connection';
import { resolvePublicWebhookUrl } from '../lib/enterpriseSync';

function makeLocalStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
}

describe('Enterprise & Desktop wiring (Batch A)', () => {
  const origStorage = globalThis.localStorage;
  const origFetch = globalThis.fetch;
  const origWindow = globalThis.window;

  beforeEach(() => {
    const store = makeLocalStorage();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store });
    const fakeWindow = {
      location: { origin: 'tauri://localhost' },
      dispatchEvent: vi.fn(),
    } as unknown as Window;
    Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origStorage });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: origFetch });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
    vi.restoreAllMocks();
  });

  it('never leaks tauri://localhost in resolved webhook URLs', () => {
    saveConnectionConfig({ mode: 'backend', backendUrl: 'https://ai.corp.example' });
    expect(resolvePublicWebhookUrl('tok_123')).toBe('https://ai.corp.example/api/v1/webhooks/tok_123');

    saveConnectionConfig({ mode: 'hybrid', backendUrl: '' });
    expect(resolvePublicWebhookUrl('tok_123')).toBe('/api/v1/webhooks/tok_123');
    expect(resolvePublicWebhookUrl('tok_123')).not.toContain('tauri://');

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { location: { origin: 'https://web.corp.example' }, dispatchEvent: vi.fn() },
    });
    expect(resolvePublicWebhookUrl('tok_456')).toBe('https://web.corp.example/api/v1/webhooks/tok_456');
  });

  it('refreshes expired accessToken via refreshToken and never calls local-skip on corporate URLs', async () => {
    saveConnectionConfig({ mode: 'hybrid', backendUrl: 'https://ai.corp.example' });
    setStoredToken('expired_access');
    setStoredRefreshToken('valid_refresh');

    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/api/v1/tenants') && calls.filter((u) => u.endsWith('/api/v1/tenants')).length === 1) {
        return new Response(JSON.stringify({ success: false, message: 'unauthorized' }), { status: 401 });
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: 'fresh_access',
              refreshToken: 'fresh_refresh',
              profile: { id: 'u1', username: 'alice' },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/tenants')) {
        return new Response(JSON.stringify({ success: true, data: [{ id: 't1' }] }), { status: 200 });
      }
      return new Response('unexpected', { status: 500 });
    });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });

    const data = await apiRequest<Array<{ id: string }>>('/api/v1/tenants');
    expect(data).toEqual([{ id: 't1' }]);
    expect(getStoredToken()).toBe('fresh_access');
    expect(getStoredRefreshToken()).toBe('fresh_refresh');
    expect(calls.some((u) => u.includes('/auth/local-skip'))).toBe(false);

    clearStoredAuthTokens();
    expect(getStoredToken()).toBeNull();
    expect(getStoredRefreshToken()).toBeNull();
  });

  it('does not silently call local-skip when refresh fails against non-loopback server', async () => {
    saveConnectionConfig({ mode: 'hybrid', backendUrl: 'https://ai.corp.example' });
    setStoredToken('expired_access');
    setStoredRefreshToken(null);

    const calls: string[] = [];
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: vi.fn(async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response(JSON.stringify({ success: false, message: 'Unauthorized' }), { status: 401 });
      }),
    });

    await expect(apiRequest('/api/v1/tenants')).rejects.toThrow(/Unauthorized/);
    expect(calls.some((u) => u.includes('/auth/local-skip'))).toBe(false);
    expect(getStoredToken()).toBeNull();
  });
});
