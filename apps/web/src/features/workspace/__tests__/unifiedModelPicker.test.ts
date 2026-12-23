import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MODEL_PICKER_FAVORITES_KEY,
  MODEL_PICKER_RECENT_KEY,
  assessModelSwitchWindow,
  classifyModelOption,
  readFavoriteModels,
  readRecentModels,
  recordRecentModel,
  toggleFavoriteModel,
} from '../modelPickerState';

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
});
