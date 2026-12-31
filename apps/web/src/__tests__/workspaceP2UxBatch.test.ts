import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import messageStreamSource from '../features/workspace/WorkspaceMessageStream.tsx?raw';
import richCardSource from '../components/RichAnswerCard.tsx?raw';
import codeBlockSource from '../components/CodeBlockCard.tsx?raw';

const memoryStorage = new Map<string, string>();
const cssProps = new Map<string, string>();
const dataset: Record<string, string> = {};

function installBrowserShims() {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (k: string) => memoryStorage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          memoryStorage.set(k, v);
        },
        removeItem: (k: string) => {
          memoryStorage.delete(k);
        },
        clear: () => {
          memoryStorage.clear();
        },
      },
      dispatchEvent: () => true,
    },
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      documentElement: {
        dataset,
        style: {
          setProperty: (k: string, v: string) => {
            cssProps.set(k, v);
          },
          getPropertyValue: (k: string) => cssProps.get(k) ?? '',
        },
      },
    },
  });
}

beforeAll(() => {
  installBrowserShims();
});
import {
  MAX_EXTRA_DIRS,
  addExtraDir,
  basenameOfDir,
  normalizeExtraDirPath,
  readExtraDirs,
  removeExtraDir,
  serializeExtraDirTags,
} from '../features/workspace/extraDirsStore';
import { parseUserDisplayParts } from '../features/workspace/workspaceTypes';
import {
  mapLocaleToSpeechLang,
  mergeDictationTranscript,
} from '../features/workspace/useVoiceDictation';
import {
  DEFAULT_NAV_ORDER,
  getDefaultSidebarNavPrefs,
  normalizeSidebarNavPrefs,
  reorderSidebarNavIds,
  resetSidebarNavPrefs,
  toggleHiddenNavId,
  togglePinnedNavId,
} from '../components/sidebarNavPrefs';
import {
  buildHeatmapCells,
  computeActivityLevel,
  readDailyUsageMap,
  recordDailyUsage,
  summarizeUsageActivity,
  syncSessionActivitySnapshot,
  toLocalDateKey,
} from '../features/workspace/usageActivityStore';
import {
  clampFontScaleStep,
  readAppearancePrefs,
  resetAppearancePrefs,
  stepFontScale,
  writeAppearancePrefs,
} from '../lib/appearancePrefs';

describe('P2-9 extraDirsStore & display parsing', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('normalizes and extracts directory basenames', () => {
    expect(normalizeExtraDirPath(' /Users/dev/repo/// ')).toBe('/Users/dev/repo');
    expect(normalizeExtraDirPath('/')).toBe('/');
    expect(basenameOfDir('/Users/dev/repo/')).toBe('repo');
    expect(basenameOfDir('/')).toBe('/');
  });

  it('deduplicates, rejects root path, enforces cap, and removes extra dirs', () => {
    const root = '/work/main';
    expect(addExtraDir(root, '/work/main/')).toEqual([]);
    addExtraDir(root, '/work/lib-a');
    addExtraDir(root, '/work/lib-b/');
    addExtraDir(root, '/work/lib-a');
    expect(readExtraDirs(root)).toEqual(['/work/lib-a', '/work/lib-b']);

    for (let i = 0; i < MAX_EXTRA_DIRS + 3; i += 1) {
      addExtraDir(root, `/work/extra-${i}`);
    }
    expect(readExtraDirs(root).length).toBe(MAX_EXTRA_DIRS);

    removeExtraDir(root, `/work/extra-${MAX_EXTRA_DIRS + 2}`);
    expect(readExtraDirs(root)).not.toContain(`/work/extra-${MAX_EXTRA_DIRS + 2}`);
  });

  it('serializes extra-dir tags and parses them cleanly without leaking XML', () => {
    const serialized = serializeExtraDirTags(['/work/shared "core"']);
    expect(serialized).toContain('path="/work/shared &quot;core&quot;"');
    const parsed = parseUserDisplayParts(`${serialized}\n\nCompare these repos.`);
    expect(parsed.attachments).toEqual([
      { kind: 'extra-dir', label: '/work/shared "core"', path: '/work/shared "core"' },
    ]);
    expect(parsed.bodyText).toBe('Compare these repos.');
  });
});

describe('P2-10 voice dictation pure helpers', () => {
  it('maps UI locales to speech recognition language tags', () => {
    expect(mapLocaleToSpeechLang('zh-CN')).toBe('zh-CN');
    expect(mapLocaleToSpeechLang('ja')).toBe('ja-JP');
    expect(mapLocaleToSpeechLang('ko')).toBe('ko-KR');
    expect(mapLocaleToSpeechLang('es')).toBe('es-ES');
    expect(mapLocaleToSpeechLang('en')).toBe('en-US');
  });

  it('merges transcript at caret with smart ASCII vs CJK spacing', () => {
    expect(mergeDictationTranscript('hello', 5, 'world')).toEqual({
      text: 'hello world',
      nextCaret: 11,
    });
    expect(mergeDictationTranscript('hello world', 5, 'brave')).toEqual({
      text: 'hello brave world',
      nextCaret: 11,
    });
    expect(mergeDictationTranscript('你好', 2, '世界')).toEqual({
      text: '你好世界',
      nextCaret: 4,
    });
    expect(mergeDictationTranscript('keep', 2, '   ')).toEqual({
      text: 'keep',
      nextCaret: 2,
    });
  });
});

describe('P2-11 sidebarNavPrefs', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('recovers missing, duplicate, legacy, and unknown IDs', () => {
    const normalized = normalizeSidebarNavPrefs({
      order: ['prs', 'unknown', 'goals', 'orca', 'workflows', 'prs'],
      pinnedIds: ['prs', 'skills', 'orca', 'workflows'],
      hiddenIds: ['skills', 'goals', 'workflows', 'invalid'],
    });
    expect(normalized.order.length).toBe(DEFAULT_NAV_ORDER.length);
    expect(normalized.order[0]).toBe('prs');
    expect(normalized.order).not.toContain('goals');
    expect(normalized.order).not.toContain('orca');
    expect(normalized.order).not.toContain('workflows');
    expect(new Set(normalized.order).size).toBe(DEFAULT_NAV_ORDER.length);
    expect(normalized.pinnedIds).toEqual(['prs']);
    expect(normalized.hiddenIds).toEqual(['skills']);
  });

  it('reorders, pins/hides mutually exclusively, and resets cleanly', () => {
    const base = getDefaultSidebarNavPrefs();
    const moved = reorderSidebarNavIds(base.order, 0, 2);
    expect(moved[2]).toBe(base.order[0]);

    const hidden = toggleHiddenNavId(base, 'scheduler');
    expect(hidden.hiddenIds).toContain('scheduler');
    expect(hidden.pinnedIds).not.toContain('scheduler');

    const pinnedBack = togglePinnedNavId(hidden, 'scheduler');
    expect(pinnedBack.pinnedIds).toContain('scheduler');
    expect(pinnedBack.hiddenIds).not.toContain('scheduler');

    expect(resetSidebarNavPrefs()).toEqual(getDefaultSidebarNavPrefs());
  });
});

describe('P2-11 usageActivityStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('records daily usage and syncs session deltas without double counting', () => {
    const key = toLocalDateKey(new Date(2026, 11, 20));
    syncSessionActivitySnapshot('s1', { turns: 2, tokens: 300, costUsd: 0.01 }, key);
    syncSessionActivitySnapshot('s1', { turns: 2, tokens: 300, costUsd: 0.01 }, key);
    syncSessionActivitySnapshot('s1', { turns: 4, tokens: 700, costUsd: 0.03 }, key);
    const map = readDailyUsageMap();
    expect(map[key].turns).toBe(4);
    expect(map[key].tokens).toBe(700);
    expect(map[key].costUsd).toBeCloseTo(0.03, 5);
  });

  it('builds chronological 84-day heatmap cells and summarizes streaks', () => {
    const ref = new Date(2026, 11, 20);
    const d0 = toLocalDateKey(ref);
    const d1 = toLocalDateKey(new Date(2026, 11, 19));
    const d2 = toLocalDateKey(new Date(2026, 11, 18));
    recordDailyUsage({ dateKey: d2, turnsDelta: 1, tokensDelta: 100 });
    recordDailyUsage({ dateKey: d1, turnsDelta: 4, tokensDelta: 400 });
    recordDailyUsage({ dateKey: d0, turnsDelta: 2, tokensDelta: 200 });

    expect(computeActivityLevel(0, 4)).toBe(0);
    expect(computeActivityLevel(1, 4)).toBe(1);
    expect(computeActivityLevel(2, 4)).toBe(2);
    expect(computeActivityLevel(3, 4)).toBe(3);
    expect(computeActivityLevel(4, 4)).toBe(4);

    const cells = buildHeatmapCells(readDailyUsageMap(), 84, ref);
    expect(cells.length).toBe(84);
    expect(cells[cells.length - 1].dateKey).toBe(d0);

    const summary = summarizeUsageActivity(cells);
    expect(summary.totalTurns).toBe(7);
    expect(summary.totalTokens).toBe(700);
    expect(summary.activeDays).toBe(3);
    expect(summary.currentStreak).toBe(3);
    expect(summary.last7Days.length).toBe(7);
  });
});

describe('P2-12 appearancePrefs', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('clamps and steps font scales accurately and persists bubble style', () => {
    expect(clampFontScaleStep(101)).toBe(100);
    expect(clampFontScaleStep(120)).toBe(115);
    expect(clampFontScaleStep(200)).toBe(125);
    expect(clampFontScaleStep(10)).toBe(90);

    expect(stepFontScale(90, -1)).toBe(90);
    expect(stepFontScale(100, 1)).toBe(105);
    expect(stepFontScale(125, 1)).toBe(125);

    writeAppearancePrefs({ fontScalePct: 110, userBubbleStyle: 'outlined' });
    expect(readAppearancePrefs()).toEqual({ fontScalePct: 110, userBubbleStyle: 'outlined' });
    expect(document.documentElement.dataset.userBubble).toBe('outlined');
    expect(document.documentElement.style.getPropertyValue('--mo-chat-font-scale')).toBe('1.1');

    expect(resetAppearancePrefs()).toEqual({ fontScalePct: 100, userBubbleStyle: 'tinted' });
  });

  it('does not block --mo-chat-font-scale with fixed text-sm/px classes in chat cards', () => {
    expect(messageStreamSource).not.toContain('min-w-0 flex-1 space-y-2 pt-0.5 text-sm');
    expect(messageStreamSource).not.toContain('mo-user-bubble max-w-[82%] space-y-2 overflow-hidden rounded-3xl px-4 py-2.5 text-sm');
    expect(richCardSource).toContain('text-[0.9em]');
    expect(richCardSource).toContain('text-[0.89em]');
    expect(codeBlockSource).toContain("calc(12.5px * var(--mo-chat-font-scale, 1))");
  });
});
