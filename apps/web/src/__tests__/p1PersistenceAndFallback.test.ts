import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteManagedProject,
  mergeDiscoveredProjects,
  readManagedProjects,
  upsertManagedProject,
} from '../features/projects/projectsStore';
import {
  CUSTOM_APPS_KEY,
  DELETED_APPS_IDS_KEY,
  SAVED_APP_COMBOS_KEY,
  deleteAppCombo,
  mergePersistedAppsState,
  readComboColorOverrides,
  readCustomApps,
  readDeletedAppIds,
  readRecentAppIds,
  readSavedAppCombos,
  saveAppCombo,
  saveCustomApp,
} from '../features/apps/appsStore';
import { resolveLiveWorkspaceRoot } from '../features/workspace/useWorkspaceInspector';
import * as localRuntime from '../lib/localRuntime';
import type { ScenarioAppDef } from '../features/apps/appsCatalog';

function makeCustomApp(id: string, nameZh: string, updatedAt: number): ScenarioAppDef {
  return {
    id,
    category: 'office',
    icon: 'fileText',
    emoji: '📄',
    color: 'cobalt',
    nameZh,
    nameEn: nameZh,
    taglineZh: '测试应用',
    taglineEn: 'Test app',
    descriptionZh: '描述',
    descriptionEn: 'Description',
    deliverablesZh: ['报告'],
    deliverablesEn: ['Report'],
    workflowZh: ['步骤'],
    workflowEn: ['Step'],
    starterPromptsZh: ['开始'],
    starterPromptsEn: ['Start'],
    skillSlugs: [],
    mcpTools: [],
    pluginIds: [],
    defaultProjectKind: 'content',
    playbookZh: '规范',
    playbookEn: 'Playbook',
    isCustom: true,
    updatedAt,
    createdAt: updatedAt,
  };
}

function installMemoryStorage(): void {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: mockStorage, configurable: true });
}

describe('P1 persistence and deleted worktree fallback', () => {
  beforeEach(() => {
    installMemoryStorage();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('recovers disk projects, preserves local tasks, and respects dismissed roots', () => {
    const manifest = {
      id: 'prj_alpha',
      name: 'Alpha',
      kind: 'code' as const,
      summary: 'Disk summary',
      rootPath: '/tmp/MateOneProjects/Alpha',
      appIds: ['dev'],
      createdAtMs: 1000,
      updatedAtMs: 2000,
    };

    const first = mergeDiscoveredProjects([manifest]);
    expect(first).toHaveLength(1);
    expect(first[0].name).toBe('Alpha');

    // Add local task & companion, re-merge should keep local metadata intact.
    upsertManagedProject({
      ...first[0],
      companionIds: ['bot_1'],
      tasks: [{ id: 't1', title: 'Ship MVP', done: false, createdAt: 3000 }],
    });
    const mergedAgain = mergeDiscoveredProjects([
      { ...manifest, name: 'Alpha Disk Renamed', updatedAtMs: 5000 },
    ]);
    expect(mergedAgain[0].tasks).toHaveLength(1);
    expect(mergedAgain[0].companionIds).toEqual(['bot_1']);

    // Explicitly deleting hides it from auto-discovery until re-upserted or cache cleared.
    deleteManagedProject('prj_alpha');
    expect(readManagedProjects()).toHaveLength(0);
    expect(mergeDiscoveredProjects([manifest])).toHaveLength(0);

    // Re-upserting clears dismissal.
    upsertManagedProject({
      id: 'prj_alpha',
      name: 'Alpha',
      rootPath: manifest.rootPath,
      kind: 'code',
      summary: 'Restored',
      appIds: ['dev'],
      companionIds: [],
      tasks: [],
    });
    expect(readManagedProjects()).toHaveLength(1);
  });

  it('hydrates empty localStorage from remote apps state and flags migration when remote is empty', () => {
    // Case 1: local has data, remote is empty -> push remote.
    saveCustomApp(makeCustomApp('custom-local', '本地应用', 100));
    saveAppCombo({ id: 'combo-local', name: '本地组合', appIds: ['docs', 'excel'] });
    const migrateRes = mergePersistedAppsState({
      customApps: [],
      savedCombos: [],
      comboColors: {},
      recentAppIds: [],
      updatedAtMs: 0,
    });
    expect(migrateRes.changedLocal).toBe(false);
    expect(migrateRes.shouldPushRemote).toBe(true);

    // Case 2: cleared localStorage hydrates from remote without pushing back.
    localStorage.clear();
    const hydrateRes = mergePersistedAppsState({
      customApps: [makeCustomApp('custom-remote', '远端应用', 500)],
      savedCombos: [
        {
          id: 'combo-remote',
          name: '远端组合',
          appIds: ['pm', 'dev'],
          createdAt: 400,
          updatedAt: 500,
        },
      ],
      comboColors: { 'combo-remote': 'teal' },
      recentAppIds: ['pm', 'dev'],
      updatedAtMs: 500,
    });
    expect(hydrateRes.changedLocal).toBe(true);
    expect(hydrateRes.shouldPushRemote).toBe(false);
    expect(readCustomApps()[0].id).toBe('custom-remote');
    expect(readSavedAppCombos()[0].name).toBe('远端组合');
    expect(readComboColorOverrides()['combo-remote']).toBe('teal');
    expect(readRecentAppIds()).toEqual(['pm', 'dev']);

    // Case 3: both exist -> picks newer updatedAt.
    localStorage.setItem(CUSTOM_APPS_KEY, JSON.stringify([makeCustomApp('custom-remote', '本地旧版', 400)]));
    const conflictRes = mergePersistedAppsState({
      customApps: [makeCustomApp('custom-remote', '远端新版', 900)],
      savedCombos: [],
      comboColors: {},
      recentAppIds: [],
      updatedAtMs: 900,
    });
    expect(conflictRes.changedLocal).toBe(true);
    expect(readCustomApps().find((a) => a.id === 'custom-remote')?.nameZh).toBe('远端新版');
  });

  it('falls back deleted worktree paths to parent project root or pure chat', async () => {
    const statSpy = vi.spyOn(localRuntime, 'statLocalPath');

    // Existing dir returns itself.
    statSpy.mockResolvedValueOnce({
      path: '/Users/demo/MateOneProjects/ProjA',
      exists: true,
      is_dir: true,
      is_git_repo: true,
      is_symlink: false,
    });
    expect(await resolveLiveWorkspaceRoot('/Users/demo/MateOneProjects/ProjA')).toBe(
      '/Users/demo/MateOneProjects/ProjA',
    );

    // Deleted worktree falls back to live parent project root.
    statSpy
      .mockResolvedValueOnce({
        path: '/Users/demo/MateOneProjects/ProjA/.mateone-worktrees/plan-b',
        exists: false,
        is_dir: false,
        is_git_repo: false,
        is_symlink: false,
      })
      .mockResolvedValueOnce({
        path: '/Users/demo/MateOneProjects/ProjA',
        exists: true,
        is_dir: true,
        is_git_repo: true,
        is_symlink: false,
      });
    expect(
      await resolveLiveWorkspaceRoot(
        '/Users/demo/MateOneProjects/ProjA/.mateone-worktrees/plan-b',
      ),
    ).toBe('/Users/demo/MateOneProjects/ProjA');

    // Deleted worktree + deleted parent project falls back to pure chat '.'.
    statSpy
      .mockResolvedValueOnce({
        path: '/Users/demo/MateOneProjects/Gone/.mateone-worktrees/wt1',
        exists: false,
        is_dir: false,
        is_git_repo: false,
        is_symlink: false,
      })
      .mockResolvedValueOnce({
        path: '/Users/demo/MateOneProjects/Gone',
        exists: false,
        is_dir: false,
        is_git_repo: false,
        is_symlink: false,
      });
    expect(
      await resolveLiveWorkspaceRoot('/Users/demo/MateOneProjects/Gone/.mateone-worktrees/wt1'),
    ).toBe('.');
  });

  it('prevents deleted combos from resurrecting across stale remote sync and respects remote tombstones', () => {
    const created = saveAppCombo({ id: 'combo-del', name: '待删除组合', appIds: ['pm', 'dev'] })!;
    deleteAppCombo('combo-del');
    expect(readSavedAppCombos()).toHaveLength(0);
    expect(readDeletedAppIds()['combo-del']).toBeGreaterThanOrEqual(created.updatedAt);

    // Stale remote snapshot still containing combo-del must NOT resurrect it.
    const staleRes = mergePersistedAppsState({
      customApps: [],
      savedCombos: [created],
      comboColors: {},
      recentAppIds: [],
      deletedIds: {},
      updatedAtMs: created.updatedAt,
    });
    expect(readSavedAppCombos()).toHaveLength(0);
    expect(staleRes.shouldPushRemote).toBe(true);

    // Remote tombstone newer than local item removes stale local item.
    localStorage.setItem(
      SAVED_APP_COMBOS_KEY,
      JSON.stringify([
        { id: 'combo-stale-local', name: '旧组合', appIds: ['docs'], createdAt: 100, updatedAt: 200 },
      ]),
    );
    localStorage.removeItem(DELETED_APPS_IDS_KEY);
    mergePersistedAppsState({
      customApps: [],
      savedCombos: [],
      comboColors: {},
      recentAppIds: [],
      deletedIds: { 'combo-stale-local': 500 },
      updatedAtMs: 500,
    });
    expect(readSavedAppCombos()).toHaveLength(0);
  });

  it('restores tasks and companionIds from discovered disk project manifests', () => {
    const discovered = mergeDiscoveredProjects([
      {
        id: 'prj_tasks',
        name: 'With Tasks',
        kind: 'code',
        summary: 'Persisted metadata',
        rootPath: '/tmp/MateOneProjects/WithTasks',
        appIds: ['full-stack-dev'],
        companionIds: ['bot_arch'],
        tasks: [
          { id: 't1', title: 'Keep checklist', done: false, createdAt: 1000 },
          { id: 't2', title: 'Done item', done: true, createdAt: 1001 },
        ],
        createdAtMs: 1000,
        updatedAtMs: 2000,
      },
    ]);
    expect(discovered).toHaveLength(1);
    expect(discovered[0].companionIds).toEqual(['bot_arch']);
    expect(discovered[0].tasks).toHaveLength(2);
    expect(discovered[0].tasks[1].done).toBe(true);
  });
});
