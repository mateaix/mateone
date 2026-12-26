import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_PLUGIN_LABELS,
  CURATED_APP_COMBOS,
  SCENARIO_APPS,
  buildCombinedAppPlaybook,
  buildCompanionPayloadFromApps,
  findAppsUsingPlugin,
  getScenarioAppById,
  mergeAppsIntoCompanionPayload,
  normalizeAppPluginId,
  resolveScenarioApps,
} from '../features/apps/appsCatalog';
import {
  deleteAppCombo,
  readRecentAppIds,
  readSavedAppCombos,
  recordRecentAppUse,
  saveAppCombo,
} from '../features/apps/appsStore';
import { normalizeBotProfile, type RawBotProfile } from '../features/bots/companionTypes';
import { buildAppPlaybookChip, buildSkillAndMcpSystemPrompt } from '../features/workspace/skillMcpContext';
import { BUILTIN_PROACTIVE_SKILLS } from '../features/workspace/proactiveCapabilities';
import { parseSectionFromPath, sectionToPath } from '../lib/router';
import {
  DEFAULT_NAV_ORDER,
  DEFAULT_PINNED_NAV_IDS,
  normalizeSidebarNavPrefs,
} from '../components/sidebarNavPrefs';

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

describe('Batch 1: Apps channel & companion bridge', () => {
  beforeEach(() => {
    localStorageShim.clear();
  });

  it('registers all 10 scenario apps and curated combos', () => {
    const requiredIds = [
      'short-video',
      'product-manager',
      'project-manager',
      'full-stack-dev',
      'qa-testing',
      'sales-growth',
      'finance-analyst',
      'doc-studio',
      'excel-studio',
      'ppt-studio',
      'blender-3d',
    ];
    expect(SCENARIO_APPS.length).toBe(11);
    for (const id of requiredIds) {
      const app = getScenarioAppById(id);
      expect(app).toBeDefined();
      expect(app?.starterPromptsZh.length).toBeGreaterThanOrEqual(3);
      expect(app?.starterPromptsEn.length).toBeGreaterThanOrEqual(3);
      expect(app?.workflowZh.length).toBeGreaterThanOrEqual(3);
    }
    const blenderApp = getScenarioAppById('blender-3d');
    expect(blenderApp?.skillSlugs).toContain('blender-3d-studio');
    expect(blenderApp?.defaultProjectKind).toBe('code');
    expect(CURATED_APP_COMBOS.length).toBeGreaterThanOrEqual(3);
  });

  it('combines apps into a deduplicated playbook and chat chip', () => {
    const apps = resolveScenarioApps(['product-manager', 'full-stack-dev', 'product-manager']);
    expect(apps.length).toBe(2);
    const playbook = buildCombinedAppPlaybook(apps, true);
    expect(playbook.title).toContain('产品经理');
    expect(playbook.title).toContain('全栈开发');
    expect(new Set(playbook.skillSlugs).size).toBe(playbook.skillSlugs.length);
    expect(new Set(playbook.pluginIds).size).toBe(playbook.pluginIds.length);
    expect(playbook.markdown).toContain('验收标准');
    expect(playbook.markdown).not.toContain('\n\n\n');

    const chip = buildAppPlaybookChip(['product-manager', 'qa-testing'], true);
    expect(chip).not.toBeNull();
    expect(chip?.key).toBe('app:product-manager+qa-testing');
    expect(chip?.content).toContain('质量测试');
  });

  it('creates companions from apps with deduplicated names and equippedAppIds', () => {
    const pm = getScenarioAppById('product-manager')!;
    const dev = getScenarioAppById('full-stack-dev')!;
    const payload = buildCompanionPayloadFromApps({
      apps: [pm, dev],
      name: '交付小队',
      defaultHarness: 'codex',
      existingBotNames: ['交付小队'],
      isZh: true,
    });
    expect(payload.name).toBe('交付小队 2');
    const tools = JSON.parse(String(payload.toolsJson)) as { equippedAppIds?: string[] };
    expect(tools.equippedAppIds).toEqual(['product-manager', 'full-stack-dev']);
    expect(tools.equippedAppIds).toHaveLength(2);
    expect(String(payload.systemInstructions)).toContain('mateone:equipped-apps:start');
  });

  it('merges apps into existing companions idempotently', () => {
    const existing: RawBotProfile = {
      id: 'bot_1',
      name: '架构师',
      defaultHarness: 'codex',
      rolePrompt: '系统架构与代码审查',
      systemInstructions: '保持回答精炼。',
      skillsJson: JSON.stringify(['arch-rfc']),
      toolsJson: JSON.stringify({
        permissionPolicy: 'plan',
        memoryEnabled: true,
        allowedMcpServers: ['mateone-lsp'],
        equippedAppIds: [],
      }),
    };
    const ppt = getScenarioAppById('ppt-studio')!;
    const first = mergeAppsIntoCompanionPayload(existing, [ppt], true);
    const afterFirst: RawBotProfile = {
      ...existing,
      systemInstructions: String(first.systemInstructions),
      skillsJson: String(first.skillsJson),
      toolsJson: String(first.toolsJson),
    };
    const second = mergeAppsIntoCompanionPayload(afterFirst, [ppt], true);

    const norm = normalizeBotProfile({
      ...afterFirst,
      systemInstructions: String(second.systemInstructions),
      skillsJson: String(second.skillsJson),
      toolsJson: String(second.toolsJson),
    });
    expect(norm.capabilities.equippedAppIds).toEqual(['ppt-studio']);
    expect(norm.capabilities.permissionPolicy).toBe('plan');
    const markerMatches = (norm.systemInstructions ?? '').match(/mateone:equipped-apps:start/g) ?? [];
    expect(markerMatches.length).toBe(1);
    expect(norm.systemInstructions).toContain('保持回答精炼。');
  });

  it('persists saved combos and recent app usage cleanly', () => {
    const created = saveAppCombo({
      name: '路演套装',
      appIds: ['product-manager', 'ppt-studio', 'ppt-studio'],
    });
    expect(created).not.toBeNull();
    expect(created?.appIds).toEqual(['product-manager', 'ppt-studio']);
    expect(readSavedAppCombos()).toHaveLength(1);

    deleteAppCombo(created!.id);
    expect(readSavedAppCombos()).toHaveLength(0);

    recordRecentAppUse(['excel-studio', 'finance-analyst']);
    recordRecentAppUse(['short-video', 'excel-studio']);
    expect(readRecentAppIds()).toEqual(['short-video', 'excel-studio', 'finance-analyst']);
  });

  it('backs every scenario app skillSlug and mcpTool with real definitions and expands them in prompt context', () => {
    const builtinSlugs = new Set(BUILTIN_PROACTIVE_SKILLS.map((s) => s.slug));
    const realMcpTools = new Set([
      'doc_outline',
      'doc_csv_to_table',
      'memory_search',
      'memory_save',
      'project_list',
      'project_read_spec',
      'browser_open_tab',
      'team_list',
    ]);
    for (const app of SCENARIO_APPS) {
      for (const slug of app.skillSlugs) {
        expect(builtinSlugs.has(slug), `missing built-in skill ${slug} on ${app.id}`).toBe(true);
      }
      for (const tool of app.mcpTools) {
        expect(realMcpTools.has(tool), `unregistered mcp tool ${tool} on ${app.id}`).toBe(true);
      }
      for (const pid of app.pluginIds) {
        expect(
          pid.startsWith('mateone-'),
          `non-canonical pluginId ${pid} on ${app.id}`,
        ).toBe(true);
        expect(
          Boolean(BUILTIN_PLUGIN_LABELS[pid]),
          `missing plugin label for ${pid} on ${app.id}`,
        ).toBe(true);
      }
    }

    expect(normalizeAppPluginId('doc-tools')).toBe('mateone-docs');
    expect(normalizeAppPluginId('browser-control-runtime')).toBe('mateone-browser');
    const projectApps = findAppsUsingPlugin('mateone-projects').map((a) => a.id);
    expect(projectApps).toEqual([
      'product-manager',
      'project-manager',
      'full-stack-dev',
      'qa-testing',
      'doc-studio',
    ]);

    const excelChip = buildAppPlaybookChip(['excel-studio'], true);
    expect(excelChip).not.toBeNull();
    const expanded = buildSkillAndMcpSystemPrompt([excelChip!], 'http://127.0.0.1:8084', []);
    expect(expanded).toContain('Excel 表格分析');
    expect(expanded).toContain('### Skill /excel-analysis');
    expect(expanded).toContain('doc_csv_to_table');
    expect(expanded).toContain('### mcp:doc_csv_to_table');
    expect(expanded).toContain('### mcp:doc_outline');
  });

  it('wires /apps into router and default sidebar navigation', () => {
    expect(sectionToPath('apps')).toBe('/apps');
    expect(parseSectionFromPath('/apps')).toBe('apps');
    expect(DEFAULT_NAV_ORDER[0]).toBe('apps');
    expect(DEFAULT_PINNED_NAV_IDS).toContain('apps');
    const normalized = normalizeSidebarNavPrefs({ order: ['scheduler'] });
    expect(normalized.order).toContain('apps');
  });
});
