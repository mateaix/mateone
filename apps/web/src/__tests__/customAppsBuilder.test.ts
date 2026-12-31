import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getAppIconTheme } from '../features/apps/AppIconBadge';
import { parseAppDraftFromFence } from '../features/apps/AppDraftChatCard';
import { resolveComboMetaForAppIds } from '../features/workspace/ComposerAttachmentTray';
import {
  ICON_LIBRARY_3D,
  JEWEL_COLOR_ORDER,
  JEWEL_COLOR_THEMES,
} from '../features/apps/iconLibrary3d';
import { BUILTIN_SLASH_COMMANDS } from '../features/workspace/composerPalette';
import { BUILTIN_PROACTIVE_SKILLS } from '../features/workspace/proactiveCapabilities';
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
    expect(first.draft.icon).toBe('scale');
    expect(first.draft.deliverables.length).toBeGreaterThanOrEqual(3);
    expect(first.draft.workflow.length).toBeGreaterThanOrEqual(3);
    expect(first.assistantReply.length).toBeGreaterThan(10);

    const refined = buildDeterministicAppDraft({
      prompt: '改名叫「合同卫士」，换个蓝色图标，表达更精炼去 AI 味，并增加验收自检清单',
      currentDraft: first.draft,
      isZh: true,
    });
    expect(refined.draft.name).toBe('合同卫士');
    expect(refined.draft.icon).toBe('scale');
    expect(refined.draft.color).toBe('cobalt');
    expect(refined.draft.playbook).toContain('结论先行');
    expect(refined.draft.workflow).toContain('按清单完成验收自检');
  });

  it('provides a 32-icon 3D preset library with 10 jewel colors and preserves custom overrides', () => {
    expect(ICON_LIBRARY_3D).toHaveLength(32);
    expect(new Set(ICON_LIBRARY_3D.map((d) => d.key)).size).toBe(32);
    expect(JEWEL_COLOR_ORDER).toHaveLength(10);
    for (const def of ICON_LIBRARY_3D) {
      expect(def.labelZh.length).toBeGreaterThan(0);
      expect(def.labelEn.length).toBeGreaterThan(0);
      expect(def.emoji.length).toBeGreaterThan(0);
      expect(JEWEL_COLOR_THEMES[def.defaultColor]).toBeDefined();
    }

    expect(getAppIconTheme('table').mid).toBe(JEWEL_COLOR_THEMES.green.mid);
    expect(getAppIconTheme('table', 'cobalt').mid).toBe(JEWEL_COLOR_THEMES.cobalt.mid);

    expect(buildDeterministicAppDraft({ prompt: '英文商务邮件润色', isZh: true }).draft.icon).toBe('mail');
    expect(buildDeterministicAppDraft({ prompt: '小红书爆款封面图文', isZh: true }).draft.icon).toBe('camera');
    expect(buildDeterministicAppDraft({ prompt: 'SQL 数据库查询优化', isZh: true }).draft.icon).toBe('database');
    expect(buildDeterministicAppDraft({ prompt: '新品发布上线清单', isZh: true }).draft.icon).toBe('rocket');

    const saved = saveCustomApp(
      draftToScenarioAppInput({
        ...buildDeterministicAppDraft({ prompt: '新品发布上线清单', isZh: true }).draft,
        color: 'sky',
      }),
    );
    expect(readCustomApps().find((a) => a.id === saved.id)?.color).toBe('sky');
    deleteCustomApp(saved.id);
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

  it('resolves curated, saved, and ad-hoc combo metadata with localized names', () => {
    const bizZh = resolveComboMetaForAppIds(['excel-studio', 'finance-analyst', 'ppt-studio'], true);
    expect(bizZh.color).toBe('teal');
    expect(bizZh.matchedName).toBe('经营复盘分析');
    expect(bizZh.summary).toBe('表格数据清洗 → 财务盈亏洞察 → 管理层演示');

    const bizEn = resolveComboMetaForAppIds(['ppt-studio', 'excel-studio', 'finance-analyst'], false);
    expect(bizEn.color).toBe('teal');
    expect(bizEn.matchedName).toBe('Business Review Suite');
    expect(bizEn.summary).toBe('Spreadsheet analysis → financial insight → exec deck');

    const saved = saveAppCombo({
      name: 'QA Audit Trio',
      appIds: ['qa-testing', 'doc-studio'],
      color: 'cobalt',
    });
    const savedMeta = resolveComboMetaForAppIds(['doc-studio', 'qa-testing'], true);
    expect(savedMeta.color).toBe('cobalt');
    expect(savedMeta.matchedName).toBe(saved!.name);

    const adhoc = resolveComboMetaForAppIds(['excel-studio', 'qa-testing'], true);
    expect(adhoc.color).toBe('violet');
    expect(adhoc.matchedName).toBeUndefined();
  });

  it('registers /app command and app-creator skill and parses mateone-app chat fences', () => {
    expect(BUILTIN_SLASH_COMMANDS.some((c) => c.name === 'app')).toBe(true);
    const skill = BUILTIN_PROACTIVE_SKILLS.find((s) => s.slug === 'app-creator');
    expect(skill?.contentMarkdown).toContain('mateone-app');

    const valid = parseAppDraftFromFence(
      JSON.stringify({
        name: '周报助手',
        category: 'office',
        icon: 'calendar',
        color: 'sky',
        tagline: '自动汇总每周工作重点与下周计划',
        deliverables: ['周报摘要', '风险清单', '下周待办'],
        workflow: ['汇总进展', '提炼亮点', '整理待办'],
        playbook: '结论先行，语言简洁。',
      }),
      true,
    );
    expect(valid?.name).toBe('周报助手');
    expect(valid?.icon).toBe('calendar');
    expect(valid?.color).toBe('sky');
    expect(valid?.deliverables).toEqual(['周报摘要', '风险清单', '下周待办']);

    const fallbackIcon = parseAppDraftFromFence(
      JSON.stringify({ name: '法务审查器', icon: 'nonexistent-icon', color: 'bad-color' }),
      true,
    );
    expect(fallbackIcon?.icon).toBe('scale');
    expect(parseAppDraftFromFence('{"name":', true)).toBeNull();

    // Custom apps also appear in getAllScenarioApps() for project linking
    const custom = saveCustomApp(draftToScenarioAppInput(valid!));
    expect(getAllScenarioApps().some((a) => a.id === custom.id)).toBe(true);
    deleteCustomApp(custom.id);
  });

  it('enforces Quiet Mineral & Ink semantic tokens across all app colors and components', () => {
    for (const [id, theme] of Object.entries(JEWEL_COLOR_THEMES)) {
      expect(theme.wellBg, id).toMatch(/^var\(--mo-tone-(accent|info|success|warning|danger|violet)-bg\)$/);
      expect(theme.wellBorder, id).toMatch(/^var\(--mo-tone-(accent|info|success|warning|danger|violet)-border\)$/);
      expect(theme.wellFg, id).toMatch(/^var\(--mo-tone-(accent|info|success|warning|danger|violet)-fg\)$/);
      expect(theme.wellIcon, id).toMatch(/^var\(--mo-tone-(accent|info|success|warning|danger|violet)-icon\)$/);
    }

    const proc = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => unknown } }).process;
    const fs = proc.getBuiltinModule('node:fs') as {
      readdirSync: (p: string) => string[];
      readFileSync: (p: string, enc: string) => string;
    };
    const path = proc.getBuiltinModule('node:path') as { join: (...parts: string[]) => string; dirname: (p: string) => string };
    const url = proc.getBuiltinModule('node:url') as { fileURLToPath: (u: string) => string };
    const appsDir = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '../features/apps');
    const banned = [
      '#fb7185',
      '#e11d48',
      '#38bdf8',
      '#e879f9',
      '#059669',
      'emerald-500',
      'indigo-500',
      'red-500',
    ];
    for (const file of fs.readdirSync(appsDir)) {
      if (!file.endsWith('.ts') && !file.endsWith('.tsx') && !file.endsWith('.css')) continue;
      const content = fs.readFileSync(path.join(appsDir, file), 'utf-8');
      for (const token of banned) {
        expect(content, `${file} contains banned legacy token ${token}`).not.toContain(token);
      }
    }
  });
});
