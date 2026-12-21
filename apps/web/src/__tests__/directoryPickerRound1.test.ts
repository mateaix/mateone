import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compactParentHint,
  createLocalDirectoryAdapter,
  isExplicitPureChatMode,
  isPureChatRoot,
  setExplicitPureChatMode,
} from '../features/workspace/directoryBrowseAdapter';
import {
  FAVORITE_WORKSPACE_ROOTS_KEY,
  getFavoriteWorkspaceRoots,
  isFavoriteWorkspaceRoot,
  mergePinnedAndRecentRoots,
  removeFavoriteWorkspaceRoot,
  toggleFavoriteWorkspaceRoot,
} from '../features/workspace/workspaceProjectsStore';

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

describe('directoryBrowseAdapter helpers', () => {
  it('detects pure-chat workspace root cleanly', () => {
    expect(isPureChatRoot('')).toBe(true);
    expect(isPureChatRoot('   ')).toBe(true);
    expect(isPureChatRoot('.')).toBe(true);
    expect(isPureChatRoot('/Users/alex/Codes/app')).toBe(false);
    expect(isPureChatRoot('C:\\dev\\app')).toBe(false);
  });

  it('persists explicit pure-chat opt-in flag cleanly', () => {
    const memStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memStorage);
    try {
      expect(isExplicitPureChatMode()).toBe(false);
      setExplicitPureChatMode(true);
      expect(isExplicitPureChatMode()).toBe(true);
      setExplicitPureChatMode(false);
      expect(isExplicitPureChatMode()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('compacts POSIX, macOS home, deep, and Windows parent hints', () => {
    expect(compactParentHint('.')).toBe('');
    expect(compactParentHint('/')).toBe('');
    expect(compactParentHint('/Users/alex/Codes/mateone')).toBe('~/Codes');
    expect(compactParentHint('/home/dev/work/proj/web')).toBe('~/work/proj');
    expect(compactParentHint('/Users/alex/a/b/c/d/repo')).toBe('…/c/d');
    expect(compactParentHint('/opt/services/api')).toBe('/opt/services');
    expect(compactParentHint('/var/lib/docker/volumes/data/app')).toBe('…/volumes/data');
    expect(compactParentHint('C:\\dev\\app')).toBe('C:\\dev');
    expect(compactParentHint('D:\\workspace\\team\\org\\sub\\repo')).toBe('…\\org\\sub');
  });
});

describe('workspaceProjectsStore', () => {
  let memStorage: Storage;

  beforeEach(() => {
    memStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('toggles, persists, and removes favorite roots while ignoring pure chat', () => {
    expect(getFavoriteWorkspaceRoots()).toEqual([]);
    toggleFavoriteWorkspaceRoot('.');
    expect(getFavoriteWorkspaceRoots()).toEqual([]);

    toggleFavoriteWorkspaceRoot('/Users/alex/Codes/alpha');
    expect(isFavoriteWorkspaceRoot('/Users/alex/Codes/alpha')).toBe(true);
    expect(isFavoriteWorkspaceRoot('/Users/alex/Codes/alpha/')).toBe(true);
    expect(JSON.parse(memStorage.getItem(FAVORITE_WORKSPACE_ROOTS_KEY) || '[]')).toHaveLength(1);

    toggleFavoriteWorkspaceRoot('/Users/alex/Codes/beta');
    expect(getFavoriteWorkspaceRoots().map((r) => r.name)).toEqual(['beta', 'alpha']);

    removeFavoriteWorkspaceRoot('/Users/alex/Codes/beta');
    expect(getFavoriteWorkspaceRoots().map((r) => r.name)).toEqual(['alpha']);

    toggleFavoriteWorkspaceRoot('/Users/alex/Codes/alpha');
    expect(getFavoriteWorkspaceRoots()).toEqual([]);
  });

  it('merges pinned first, deduplicates, and excludes active/extra dirs', () => {
    const merged = mergePinnedAndRecentRoots(
      [
        { path: '/repo/pinned-a', name: 'pinned-a' },
        { path: '/repo/current', name: 'current' },
        { path: '.', name: '.' },
      ],
      [
        { path: '/repo/pinned-a', name: 'pinned-a' },
        { path: '/repo/extra-1', name: 'extra-1' },
        { path: '/repo/recent-b', name: 'recent-b' },
      ],
      ['/repo/current', '/repo/extra-1/'],
    );
    expect(merged).toEqual([
      { path: '/repo/pinned-a', name: 'pinned-a', pinned: true },
      { path: '/repo/recent-b', name: 'recent-b', pinned: false },
    ]);
  });
});

describe('createLocalDirectoryAdapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls listDir, createDir, and statPath with expected payloads', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (String(url).includes('list-dirs')) {
        return new Response(
          JSON.stringify({
            current_path: body.path || '/tmp',
            parent_path: '/',
            quick_roots: [],
            drives: [],
            entries: [{ name: 'demo', path: '/tmp/demo', is_git_repo: true, is_symlink: false }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (String(url).includes('mkdir')) {
        return new Response(
          JSON.stringify({ path: `${body.parent_path}/${body.name}`, created: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          path: body.path,
          exists: true,
          is_dir: true,
          is_git_repo: true,
          is_symlink: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = createLocalDirectoryAdapter();
    const list = await adapter.listDir('/tmp', true);
    expect(list.current_path).toBe('/tmp');
    expect(list.entries[0]?.name).toBe('demo');

    const mk = await adapter.createDir?.('/tmp', 'new-proj');
    expect(mk).toEqual({ path: '/tmp/new-proj', created: true });

    const st = await adapter.statPath?.('/tmp/new-proj');
    expect(st?.exists).toBe(true);
    expect(st?.is_dir).toBe(true);
  });
});
