import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleLocalMemoryApiRequest } from '../lib/localMemoryStore';
import { handleLocalOfflineApiRequest } from '../lib/localWorkspaceStore';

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

describe('admin and devices local offline resilience', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('offline', { status: 503 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns { nodes, edges } from local /api/v1/memory/graph instead of an array', async () => {
    const graph = (await handleLocalMemoryApiRequest(
      '/api/v1/memory/graph',
      'GET',
      {},
    )) as { nodes?: unknown; edges?: unknown };
    expect(Array.isArray(graph.nodes)).toBe(true);
    expect(Array.isArray(graph.edges)).toBe(true);
  });

  it('handles local /api/v1/memory/edges POST cleanly', async () => {
    const edge = (await handleLocalMemoryApiRequest('/api/v1/memory/edges', 'POST', {
      sourceMemoryId: 'm1',
      targetMemoryId: 'm2',
      relation: 'RELATES_TO',
    })) as { id: string; sourceMemoryId: string; targetMemoryId: string };
    expect(edge.sourceMemoryId).toBe('m1');
    expect(edge.targetMemoryId).toBe('m2');
    expect(edge.id).toMatch(/^ledge_/);
  });

  it('returns empty arrays for devices, ssh-hosts, and cloud-computers in local mode', async () => {
    expect(await handleLocalOfflineApiRequest('/api/v1/devices', { method: 'GET' })).toEqual([]);
    expect(await handleLocalOfflineApiRequest('/api/v1/ssh-hosts', { method: 'GET' })).toEqual([]);
    expect(
      await handleLocalOfflineApiRequest('/api/v1/cloud-computers', { method: 'GET' }),
    ).toEqual([]);
  });
});
