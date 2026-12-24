import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  buildDeterministicAppDraft,
  draftToScenarioAppInput,
  scenarioAppToDraft,
} from '../features/apps/appBuilderDraft';
import {
  SCENARIO_APPS,
  buildCombinedAppPlaybook,
  buildCompanionPayloadFromApps,
  getAllScenarioApps,
  getScenarioAppById,
  resolveScenarioApps,
} from '../features/apps/appsCatalog';
import {
  deleteCustomApp,
  readComboColorOverrides,
  readCustomApps,
  readSavedAppCombos,
  saveAppCombo,
  saveCustomApp,
  setComboColor,
} from '../features/apps/appsStore';

const memoryStorage = new Map<string, string>();
const localStorageShim = {
  getItem: (k: string) => memoryStorage.get(k) ?? null,
  setItem: (k: string, v: string) => {
    memoryStorage.set(k, String(v));
  },
  removeItem: (k: string) => {
    memoryStorage.delete(k);
  },
  clear: () => {
    memoryStorage.clear();
  },
};

beforeAll(() => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: localStorageShim,
      dispatchEvent: () => true,
    },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: localStorageShim,
  });
});

describe('Custom Apps & Conversational Builder', () => {
  beforeEach(() => {
    localStorageShim.clear();
  });

  it('generates an initial app draft from natural language and refines it across turns', () => {
    const first = buildDeterministicAppDraft({
      prompt: '帮我做一个法务合同风险审查应用',
      isZh: true,
    });
    expect(first.draft.icon).toBe('shield');
    expect(first.draft.deliverables.length).toBeGreaterThanOrEqual(3);
    expect(first.draft.workflow.length).toBeGreaterThanOrEqual(3);
    expect(first.assistantReply.length).toBeGreaterThan(10);

    const refined = buildDeterministicAppDraft({
      prompt: '改名叫「合同卫士」，换个蓝色图标，表达更精炼去 AI 味，并增加验收自检清单',
      currentDraft: first.draft,
      isZh: true,
    });
    expect(refined.draft.name).toBe('合同卫士');
    expect(refined.draft.icon).toBe('compass');
    expect(refined.draft.playbook).toContain('结论先行');
    expect(refined.draft.workflow).toContain('按清单完成验收自检');
  });

  it('persists custom apps and seamlessly resolves them in catalog, combos, and companion bridge', () => {
    const gen = buildDeterministicAppDraft({
      prompt: '小红书爆款图文策划',
      isZh: true,
    });
    const saved = saveCustomApp(draftToScenarioAppInput(gen.draft));
    expect(saved.isCustom).toBe(true);
    expect(readCustomApps()).toHaveLength(1);
    expect(getAllScenarioApps()).toHaveLength(SCENARIO_APPS.length + 1);
    expect(getScenarioAppById(saved.id)?.nameZh).toBe(saved.nameZh);

    const resolved = resolveScenarioApps([saved.id, 'ppt-studio']);
    expect(resolved).toHaveLength(2);
    const playbook = buildCombinedAppPlaybook(resolved, true);
    expect(playbook.title).toContain(saved.nameZh);

    const botPayload = buildCompanionPayloadFromApps({
      apps: [saved],
      defaultHarness: 'codex',
      isZh: true,
    });
    const tools = JSON.parse(String(botPayload.toolsJson)) as { equippedAppIds?: string[] };
    expect(tools.equippedAppIds).toEqual([saved.id]);

    // Fork built-in app into draft cleanly
    const forkDraft = scenarioAppToDraft(SCENARIO_APPS[0], true, true);
    expect(forkDraft.id).toBeUndefined();
    expect(forkDraft.name).toContain('定制版');

    deleteCustomApp(saved.id);
    expect(readCustomApps()).toHaveLength(0);
    expect(getAllScenarioApps()).toHaveLength(SCENARIO_APPS.length);
  });

  it('persists combo group color overrides and syncs saved combo colors', () => {
    const combo = saveAppCombo({
      name: 'Release Squad',
      appIds: ['product-manager', 'full-stack-dev'],
      color: 'emerald',
    });
    expect(combo).not.toBeNull();
    expect(combo?.color).toBe('emerald');

    const afterCurated = setComboColor('combo-product-ship', 'crimson');
    expect(afterCurated['combo-product-ship']).toBe('crimson');
    expect(readComboColorOverrides()['combo-product-ship']).toBe('crimson');

    const afterSaved = setComboColor(combo!.id, 'amber');
    expect(afterSaved[combo!.id]).toBe('amber');
    expect(readSavedAppCombos().find((c) => c.id === combo!.id)?.color).toBe('amber');
  });
});
