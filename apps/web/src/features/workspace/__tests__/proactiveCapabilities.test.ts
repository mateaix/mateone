import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALWAYS_ON_SKILLS_KEY,
  detectCliTakeoverSuggestion,
  matchProactiveSkills,
  mergeCatalogWithBuiltinSkills,
  readAlwaysOnSkillSlugs,
  toggleAlwaysOnSkill,
} from '../proactiveCapabilities';
import { buildSkillAndMcpSystemPrompt, consumeLaunchContextFromUrl } from '../skillMcpContext';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

describe('proactiveCapabilities', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('merges built-in workflow skills and lets user skills override same slug', () => {
    const merged = mergeCatalogWithBuiltinSkills(
      [
        {
          id: 'custom-1',
          slug: 'code-review',
          name: 'My Review',
          summary: 'Custom checklist',
          contentMarkdown: 'Use custom checklist',
        },
      ],
      true,
    );
    expect(merged.find((s) => s.slug === 'code-review')?.name).toBe('My Review');
    expect(merged.some((s) => s.slug === 'product-prd')).toBe(true);
    expect(merged.some((s) => s.slug === 'arch-rfc')).toBe(true);
    expect(merged.some((s) => s.slug === 'ui-prototype')).toBe(true);
  });

  it('toggles and persists always-on skill slugs', () => {
    expect(toggleAlwaysOnSkill('code-review')).toEqual(['code-review']);
    expect(toggleAlwaysOnSkill('arch-rfc')).toEqual(['arch-rfc', 'code-review']);
    expect(readAlwaysOnSkillSlugs()).toEqual(['arch-rfc', 'code-review']);
    expect(JSON.parse(localStorage.getItem(ALWAYS_ON_SKILLS_KEY) || '[]')).toEqual([
      'arch-rfc',
      'code-review',
    ]);
    expect(toggleAlwaysOnSkill('code-review')).toEqual(['arch-rfc']);
  });

  it('matches relevant proactive skills while skipping attached, always-on, and slash commands', () => {
    const matched = matchProactiveSkills({
      draft: '请帮我写一份订单服务高可用架构方案',
      skills: [],
      attachedKeys: new Set(),
      alwaysOnSlugs: new Set(),
      isZh: true,
    });
    expect(matched.map((s) => s.slug)).toContain('arch-rfc');

    expect(
      matchProactiveSkills({
        draft: '请帮我写一份订单服务高可用架构方案',
        skills: [],
        attachedKeys: new Set(['skill:arch-rfc']),
        alwaysOnSlugs: new Set(),
        isZh: true,
      }).map((s) => s.slug),
    ).not.toContain('arch-rfc');

    expect(
      matchProactiveSkills({
        draft: '/arch-rfc 写方案',
        skills: [],
        attachedKeys: new Set(),
        alwaysOnSlugs: new Set(),
        isZh: true,
      }),
    ).toEqual([]);
  });

  it('suggests ready CLI takeover for engineering tasks on non-CLI models', () => {
    const options = [
      { value: 'local::ollama::gemma4', label: 'Gemma 4' },
      { value: 'cli::qoder', label: 'Qoder CLI', description: '国内 · 未登录 · 需认证' },
      { value: 'cli::codex', label: 'Codex CLI', description: 'GPT-6.3-astra · 已认证' },
    ];
    expect(
      detectCliTakeoverSuggestion({
        draft: '请排查这个仓库里的测试并修复 bug',
        modelSelection: 'local::ollama::gemma4',
        compareMode: false,
        modelSourceOptions: options,
      }),
    ).toEqual({ cliValue: 'cli::codex', cliLabel: 'Codex CLI' });

    expect(
      detectCliTakeoverSuggestion({
        draft: '请排查这个仓库里的测试并修复 bug',
        modelSelection: 'cli::codex',
        compareMode: false,
        modelSourceOptions: options,
      }),
    ).toBeNull();

    expect(
      detectCliTakeoverSuggestion({
        draft: '今天天气不错，给我讲个笑话',
        modelSelection: 'local::ollama::gemma4',
        compareMode: false,
        modelSourceOptions: options,
      }),
    ).toBeNull();
  });

  it('auto-injects always-on skills into the system prompt without polluting user bubbles', () => {
    toggleAlwaysOnSkill('code-review');
    const prompt = buildSkillAndMcpSystemPrompt([], 'http://127.0.0.1:18084', []);
    expect(prompt).toContain('[ATTACHED SKILLS]');
    expect(prompt).toContain('/code-review');
  });

  it('hydrates built-in skill slugs from /chat?skill=<builtin> URL params', () => {
    const fakeHistory = { replaceState: vi.fn() };
    vi.stubGlobal('window', {
      location: { pathname: '/chat', search: '?skill=product-prd' },
      history: fakeHistory,
    });
    const chips = consumeLaunchContextFromUrl([], [], [], 'http://127.0.0.1:8084');
    expect(chips).toHaveLength(1);
    expect(chips[0].type).toBe('skill');
    expect(chips[0].label).toBe('/product-prd');
    expect(fakeHistory.replaceState).toHaveBeenCalledTimes(1);
  });
});
