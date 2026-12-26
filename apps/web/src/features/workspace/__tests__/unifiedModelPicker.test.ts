import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MODEL_PICKER_FAVORITES_KEY,
  MODEL_PICKER_RECENT_KEY,
  assessModelSwitchWindow,
  buildModelPickerRailItems,
  classifyModelOption,
  readFavoriteModels,
  readRecentModels,
  recordRecentModel,
  resolveOptionRailKey,
  toggleFavoriteModel,
} from '../modelPickerState';
import { hasProviderLogoBrand, resolveCliBrandKey } from '../../models/ProviderLogo';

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

describe('modelPickerState', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('classifies model options into the correct rail categories', () => {
    expect(classifyModelOption({ value: 'auto', label: 'Auto' })).toBe('all');
    expect(classifyModelOption({ value: 'none', label: 'Fallback' })).toBe('all');
    expect(classifyModelOption({ value: 'cli::codex', label: 'Codex CLI' })).toBe('cli');
    expect(
      classifyModelOption({ value: 'local::magpie::http://127.0.0.1:3425::gpt-5', label: 'GPT-5' }),
    ).toBe('magpie');
    expect(
      classifyModelOption({ value: 'local::ollama::qwen3:8b', label: 'Qwen 3 8B' }),
    ).toBe('local');
    expect(classifyModelOption({ value: 'cloud::deepseek-v3', label: 'DeepSeek V3' })).toBe('cloud');
    expect(classifyModelOption({ value: 'custom::prov-1::glm-5', label: 'GLM-5' })).toBe('custom');
  });

  it('toggles and persists favorite models while ignoring auto/none', () => {
    expect(toggleFavoriteModel('auto')).toEqual([]);
    expect(toggleFavoriteModel('none')).toEqual([]);

    expect(toggleFavoriteModel('cli::codex')).toEqual(['cli::codex']);
    expect(toggleFavoriteModel('local::ollama::qwen3')).toEqual([
      'local::ollama::qwen3',
      'cli::codex',
    ]);
    expect(readFavoriteModels()).toEqual(['local::ollama::qwen3', 'cli::codex']);

    expect(toggleFavoriteModel('cli::codex')).toEqual(['local::ollama::qwen3']);
    expect(JSON.parse(localStorage.getItem(MODEL_PICKER_FAVORITES_KEY) || '[]')).toEqual([
      'local::ollama::qwen3',
    ]);
  });

  it('records MRU recent models capped at 8 entries without duplicates', () => {
    expect(recordRecentModel('auto')).toEqual([]);
    expect(recordRecentModel('none')).toEqual([]);

    for (let i = 1; i <= 10; i += 1) {
      recordRecentModel(`cli::agent-${i}`);
    }
    expect(readRecentModels()).toHaveLength(8);
    expect(readRecentModels()[0]).toBe('cli::agent-10');
    expect(readRecentModels()[7]).toBe('cli::agent-3');

    recordRecentModel('cli::agent-5');
    expect(readRecentModels()[0]).toBe('cli::agent-5');
    expect(readRecentModels()).toHaveLength(8);
    expect(JSON.parse(localStorage.getItem(MODEL_PICKER_RECENT_KEY) || '[]')[0]).toBe(
      'cli::agent-5',
    );
  });

  it('assesses context window switch risk accurately', () => {
    expect(assessModelSwitchWindow(0, 'local::ollama::deepseek-r1', 'DeepSeek')).toEqual({
      level: 'ok',
      projectedPct: 0,
      targetLimit: 128_000,
    });

    expect(assessModelSwitchWindow(50_000, 'auto', 'Auto').level).toBe('ok');

    // DeepSeek window is 128k: 105k is ~82% (warn), 140k is ~109% (overflow)
    expect(assessModelSwitchWindow(105_000, 'cloud::deepseek-v3', 'DeepSeek V3')).toEqual({
      level: 'warn',
      projectedPct: 82,
      targetLimit: 128_000,
    });
    expect(assessModelSwitchWindow(140_000, 'cloud::deepseek-v3', 'DeepSeek V3')).toEqual({
      level: 'overflow',
      projectedPct: 109,
      targetLimit: 128_000,
    });

    // Gemini 2 window is 1M: 140k is well within limits
    expect(assessModelSwitchWindow(140_000, 'cloud::gemini-2.5-pro', 'Gemini 2.5 Pro')).toEqual({
      level: 'ok',
      projectedPct: 14,
      targetLimit: 1_000_000,
    });
  });

  it('builds per-source brand logo rail items with dividers', () => {
    const items = buildModelPickerRailItems(
      [
        { value: 'auto', label: 'Auto' },
        {
          value: 'local::magpie::http://127.0.0.1:3425::gpt-5',
          label: 'GPT-5',
          railKey: 'magpie',
          railLabel: 'Magpie',
          railBrand: 'magpie',
          railKind: 'provider',
          railRouteBadge: true,
        },
        {
          value: 'local::magpie::http://127.0.0.1:3425::claude-4',
          label: 'Claude 4',
        },
        {
          value: 'local::ollama::qwen3:8b',
          label: 'Qwen 3 8B',
        },
        {
          value: 'custom::prov-1::glm-5',
          label: 'GLM-5',
          description: 'Zhipu Relay',
        },
        {
          value: 'cloud::deepseek-v3',
          label: 'DeepSeek V3',
        },
        { value: 'cli::claude-code', label: 'Claude Code CLI' },
        { value: 'cli::codex', label: 'Codex CLI' },
        { value: 'cli::cursor', label: 'Cursor Agent CLI' },
        { value: 'cli::aider', label: 'Aider CLI' },
      ],
      {
        all: 'All sources',
        cloud: 'Cloud',
        magpie: 'Magpie',
        local: 'Local models',
        custom: 'Custom',
      },
    );

    expect(items.map((i) => i.id)).toEqual([
      'all',
      'magpie',
      'local:ollama',
      'custom:prov-1',
      'cloud',
      'cli:claude-code',
      'cli:codex',
      'cli:cursor',
      'cli:aider',
    ]);
    expect(items[0]).toMatchObject({ kind: 'all', count: 10 });
    expect(items[0]?.separatorBefore).toBeUndefined();
    expect(items[1]).toMatchObject({
      id: 'magpie',
      kind: 'provider',
      brand: 'magpie',
      routeBadge: true,
      count: 2,
      separatorBefore: true,
    });
    expect(items[2]).toMatchObject({
      id: 'local:ollama',
      kind: 'provider',
      label: 'Ollama',
      brand: 'ollama',
      count: 1,
    });
    expect(items[3]).toMatchObject({
      id: 'custom:prov-1',
      kind: 'provider',
      label: 'Zhipu Relay',
      count: 1,
    });
    expect(items[4]).toMatchObject({
      id: 'cloud',
      kind: 'provider',
      label: 'Cloud',
      brand: 'mateone',
      count: 1,
    });
    expect(items[5]).toMatchObject({
      id: 'cli:claude-code',
      kind: 'cli',
      brand: 'claude-code',
      count: 1,
      separatorBefore: true,
    });
    expect(items[6]).toMatchObject({ id: 'cli:codex', kind: 'cli', brand: 'codex-cli', count: 1 });
    expect(items[7]).toMatchObject({ id: 'cli:cursor', kind: 'cli', brand: 'cursor', count: 1 });
    expect(items[8]).toMatchObject({ id: 'cli:aider', kind: 'cli', brand: 'aider', count: 1 });
    expect(resolveOptionRailKey({ value: 'cli::kimi-code', label: 'Kimi Code CLI' })).toBe('cli:kimi-code');
  });

  it('maps CLI harness kinds to dedicated vector brand marks with zero fallback gaps', () => {
    expect(resolveCliBrandKey('claude-code', 'anthropic')).toBe('claude-code');
    expect(resolveCliBrandKey('codex', 'openai')).toBe('codex-cli');
    expect(resolveCliBrandKey('pi', 'pi')).toBe('pi');
    expect(resolveCliBrandKey('cursor', 'cursor')).toBe('cursor');
    expect(resolveCliBrandKey('aider', 'aider')).toBe('aider');

    const expectedBrands = [
      'claude-code',
      'codex-cli',
      'cursor',
      'aider',
      'pi',
      'magpie',
      'ollama',
      'moonshot',
      'google',
      'alibaba',
      'opencode',
      'deepseek',
      'openai',
      'anthropic',
      'factory',
      'goose',
      'amp',
      'cline',
      'augment',
      'kilo',
      'crush',
      'openhands',
      'atlassian',
      'roocode',
      'plandex',
    ];
    for (const brand of expectedBrands) {
      expect(hasProviderLogoBrand(brand), `missing SVG brand mark for "${brand}"`).toBe(true);
    }
  });
});
