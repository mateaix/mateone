import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONNECTION_CONFIG,
  isLoopbackUrl,
  normalizeEndpointUrl,
  resolveBackendUrl,
} from '../lib/connection';

describe('connection helpers', () => {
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
});
