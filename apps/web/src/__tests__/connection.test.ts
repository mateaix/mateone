import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CONNECTION_CONFIG,
  getConnectionConfig,
  isLoopbackUrl,
  normalizeEndpointUrl,
  resolveBackendUrl,
} from '../lib/connection';

describe('connection helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes trailing slashes and keeps loopback defaults', () => {
    expect(normalizeEndpointUrl(' http://127.0.0.1:8081/// ')).toBe('http://127.0.0.1:8081');
    expect(DEFAULT_CONNECTION_CONFIG.localBridgeUrl).toBe('http://127.0.0.1:8081');
    expect(DEFAULT_CONNECTION_CONFIG.localRuntimeUrl).toBe('http://127.0.0.1:8082');
    expect(DEFAULT_CONNECTION_CONFIG.localRelayUrl).toBe('http://127.0.0.1:8083');
    expect(DEFAULT_CONNECTION_CONFIG.localMcpUrl).toBe('http://127.0.0.1:8084');
  });

  it('distinguishes loopback URLs from remote origins', () => {
    expect(isLoopbackUrl('')).toBe(true);
    expect(isLoopbackUrl('/api/v1/health')).toBe(true);
    expect(isLoopbackUrl('http://127.0.0.1:18080')).toBe(true);
    expect(isLoopbackUrl('http://localhost:5173')).toBe(true);
    expect(isLoopbackUrl('https://api.example.com')).toBe(false);
  });

  it('resolves backend paths with explicit or empty base URLs', () => {
    expect(resolveBackendUrl('api/v1/sessions', 'http://127.0.0.1:18080/')).toBe(
      'http://127.0.0.1:18080/api/v1/sessions',
    );
    expect(resolveBackendUrl('/api/v1/sessions', '')).toBe('/api/v1/sessions');
    expect(resolveBackendUrl('https://remote.example.com/hook', 'http://127.0.0.1:18080')).toBe(
      'https://remote.example.com/hook',
    );
  });

  it('adopts injected mateone start local ports unless overridden in localStorage', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    });
    vi.stubGlobal('window', {
      __MATEONE_LOCAL_PORTS__: {
        bridgePort: 19081,
        runtimePort: 19082,
        relayPort: 19083,
        mcpPort: 19084,
      },
    });

    const cfg = getConnectionConfig();
    expect(cfg.localBridgeUrl).toBe('http://127.0.0.1:19081');
    expect(cfg.localRuntimeUrl).toBe('http://127.0.0.1:19082');
    expect(cfg.localRelayUrl).toBe('http://127.0.0.1:19083');
    expect(cfg.localMcpUrl).toBe('http://127.0.0.1:19084');

    store.set(
      'mateone.connection.v1',
      JSON.stringify({ localRuntimeUrl: 'http://127.0.0.1:28082' }),
    );
    const overridden = getConnectionConfig();
    expect(overridden.localRuntimeUrl).toBe('http://127.0.0.1:28082');
    expect(overridden.localBridgeUrl).toBe('http://127.0.0.1:19081');

    // Stale stock default (:8082) yields to host-injected runtime port (:19082)
    store.set(
      'mateone.connection.v1',
      JSON.stringify({ localRuntimeUrl: 'http://127.0.0.1:8082' }),
    );
    const migrated = getConnectionConfig();
    expect(migrated.localRuntimeUrl).toBe('http://127.0.0.1:19082');
  });
});
