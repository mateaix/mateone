import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isPathStale,
  probePathsExistence,
} from '../features/workspace/workspacePathHealth';
import {
  addRemoteSavedProject,
  createRelayOnlyDeviceAdapter,
  createRemoteEndpointAdapter,
  discoverBrowseTargets,
  getRemoteSavedProjects,
  removeRemoteSavedProject,
} from '../features/workspace/remoteBrowseAdapters';
import { CONNECTION_STORAGE_KEY } from '../lib/connection';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('workspacePathHealth', () => {
  it('classifies ok, missing, and not-dir while skipping pure chat and failing open', async () => {
    const statMock = vi.fn(async (path: string) => {
      if (path.includes('missing')) {
        return { path, exists: false, is_dir: false, is_git_repo: false, is_symlink: false };
      }
      if (path.includes('plain-file')) {
        return { path, exists: true, is_dir: false, is_git_repo: false, is_symlink: false };
      }
      if (path.includes('timeout')) {
        throw new Error('network error');
      }
      return { path, exists: true, is_dir: true, is_git_repo: true, is_symlink: false };
    });

    const result = await probePathsExistence(
      [
        '.',
        '/repo/valid',
        '/repo/valid/',
        '/repo/missing',
        '/repo/plain-file.txt',
        '/repo/timeout',
      ],
      statMock,
      2,
    );

    expect(statMock).toHaveBeenCalledTimes(4);
    expect(result['/repo/valid']).toBe('ok');
    expect(result['/repo/missing']).toBe('missing');
    expect(result['/repo/plain-file.txt']).toBe('not-dir');
    expect(result['/repo/timeout']).toBeUndefined();

    expect(isPathStale(result['/repo/valid'])).toBe(false);
    expect(isPathStale(result['/repo/missing'])).toBe(true);
    expect(isPathStale(result['/repo/plain-file.txt'])).toBe(true);
    expect(isPathStale(result['/repo/timeout'])).toBe(false);
  });
});

describe('remoteBrowseAdapters', () => {
  let memStorage: Storage;

  beforeEach(() => {
    memStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('persists per-target saved remote projects cleanly', () => {
    expect(getRemoteSavedProjects('server:prod')).toEqual([]);
    addRemoteSavedProject('server:prod', '/srv/apps/api');
    addRemoteSavedProject('server:prod', '/srv/apps/web');
    addRemoteSavedProject('server:staging', '/srv/staging/api');

    expect(getRemoteSavedProjects('server:prod').map((p) => p.name)).toEqual(['web', 'api']);
    expect(getRemoteSavedProjects('server:staging').map((p) => p.name)).toEqual(['api']);

    removeRemoteSavedProject('server:prod', '/srv/apps/web/');
    expect(getRemoteSavedProjects('server:prod').map((p) => p.path)).toEqual(['/srv/apps/api']);
  });

  it('calls remote endpoint listDir, createDir, and statPath routes', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (String(url).endsWith('/v1/files/list-dirs')) {
        return new Response(
          JSON.stringify({
            current_path: body.path || '/srv',
            parent_path: '/',
            quick_roots: [],
            entries: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (String(url).endsWith('/v1/files/mkdir')) {
        return new Response(
          JSON.stringify({ path: `${body.parent_path}/${body.name}`, created: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ path: body.path, exists: true, is_dir: true, is_git_repo: false, is_symlink: false }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = createRemoteEndpointAdapter({
      id: 'server:prod',
      label: 'Prod',
      endpointUrl: 'https://dev.example.com/',
    });
    const list = await adapter.listDir('/srv', false);
    expect(list.current_path).toBe('/srv');
    const created = await adapter.createDir?.('/srv', 'demo');
    expect(created?.created).toBe(true);
    const stat = await adapter.statPath?.('/srv/demo');
    expect(stat?.is_dir).toBe(true);
  });

  it('provides relay-only fallback error for non-browsable devices', async () => {
    const relay = createRelayOnlyDeviceAdapter({ id: 'device:1', label: 'MacBook Air' });
    await expect(relay.listDir('/Users/a')).rejects.toThrow(/relay-only/i);
  });

  it('discovers local, remote servers, cloud computers, and paired devices', async () => {
    memStorage.setItem(
      CONNECTION_STORAGE_KEY,
      JSON.stringify({
        mode: 'hybrid',
        servers: [
          { id: 'local', name: 'Local', url: 'http://127.0.0.1:18080' },
          { id: 'remote-1', name: 'Staging EU', url: 'https://staging.example.com' },
        ],
      }),
    );

    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('/api/v1/devices')) {
        return new Response(
          JSON.stringify({
            success: true,
            code: 'OK',
            message: 'ok',
            data: [
              { id: 'd1', deviceName: 'Office Mini', platform: 'macos', online: true, remoteControlEnabled: true },
              { id: 'd2', deviceName: 'Disabled', platform: 'windows', online: false, remoteControlEnabled: false },
            ],
            timestamp: Date.now(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (String(url).includes('/api/v1/cloud-computers')) {
        return new Response(
          JSON.stringify({
            success: true,
            code: 'OK',
            message: 'ok',
            data: [
              { id: 'c1', name: 'GPU Box', region: 'us-west', status: 'RUNNING', endpointUrl: 'https://gpu.example.com' },
            ],
            timestamp: Date.now(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const targets = await discoverBrowseTargets();
    expect(targets.map((tg) => tg.id)).toEqual([
      'local',
      'server:remote-1',
      'cloud:c1',
      'device:d1',
    ]);
    expect(targets.find((tg) => tg.id === 'cloud:c1')?.canBrowse).toBe(true);
    expect(targets.find((tg) => tg.id === 'device:d1')?.canBrowse).toBe(false);
  });
});
