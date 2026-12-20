import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeLineDiff,
  computeSlotMetrics,
  detectFasterSide,
} from '../features/workspace/arenaMetrics';
import {
  clearArenaStats,
  formatTopArenaLeaders,
  readArenaStats,
  recordArenaWin,
} from '../features/workspace/arenaStatsStore';

describe('arenaMetrics', () => {
  it('computes token throughput and counts accurately', () => {
    const m = computeSlotMetrics({
      latencyMs: 2000,
      inputTokens: 40,
      outputTokens: 100,
      buffer: 'hello world from mateone',
    });
    expect(m.tokensPerSec).toBe(50);
    expect(m.outputTokens).toBe(100);
    expect(m.wordCount).toBe(4);
    expect(m.charCount).toBe(24);

    const zero = computeSlotMetrics({
      latencyMs: null,
      inputTokens: 0,
      outputTokens: 0,
      buffer: '',
    });
    expect(zero.tokensPerSec).toBeNull();
    expect(zero.wordCount).toBe(0);
  });

  it('detects the faster completed side only when gap >= 50ms', () => {
    const base = { streaming: false, error: null, buffer: 'done' };
    expect(detectFasterSide({ ...base, latencyMs: 400 }, { ...base, latencyMs: 900 })).toBe('left');
    expect(detectFasterSide({ ...base, latencyMs: 1200 }, { ...base, latencyMs: 300 })).toBe('right');
    expect(detectFasterSide({ ...base, latencyMs: 500 }, { ...base, latencyMs: 530 })).toBeNull();
    expect(detectFasterSide({ ...base, latencyMs: 400, streaming: true }, { ...base, latencyMs: 900 })).toBeNull();
    expect(detectFasterSide({ ...base, latencyMs: 400, error: 'boom' }, { ...base, latencyMs: 900 })).toBeNull();
  });

  it('computes bounded LCS line diffs and similarity', () => {
    const identical = computeLineDiff('a\nb\nc', 'a\nb\nc');
    expect(identical.similarityPct).toBe(100);
    expect(identical.leftOnlyCount).toBe(0);
    expect(identical.rightOnlyCount).toBe(0);

    const partial = computeLineDiff('line1\nold\nline3', 'line1\nnew\nline3');
    expect(partial.sameCount).toBe(2);
    expect(partial.leftOnlyCount).toBe(1);
    expect(partial.rightOnlyCount).toBe(1);
    expect(partial.similarityPct).toBe(67);

    const bigLeft = Array.from({ length: 450 }, (_, i) => `row-${i}`).join('\n');
    const bigRight = Array.from({ length: 450 }, (_, i) => (i === 5 ? 'changed' : `row-${i}`)).join('\n');
    const big = computeLineDiff(bigLeft, bigRight);
    expect(big.truncated).toBe(true);
    expect(big.leftOnlyCount).toBe(1);
    expect(big.rightOnlyCount).toBe(1);
  });
});

describe('arenaStatsStore', () => {
  beforeEach(() => {
    const mem = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (k: string) => mem.get(k) ?? null,
          setItem: (k: string, v: string) => mem.set(k, v),
          removeItem: (k: string) => mem.delete(k),
        },
      },
    });
  });

  it('tracks wins/losses, ranks leaders, and clears cleanly', () => {
    recordArenaWin('Model Alpha', 'Model Beta');
    recordArenaWin('Model Alpha', 'Model Gamma');
    recordArenaWin('Model Beta', 'Model Gamma');

    const stats = readArenaStats();
    expect(stats['Model Alpha'].wins).toBe(2);
    expect(stats['Model Alpha'].losses).toBe(0);
    expect(stats['Model Beta'].wins).toBe(1);
    expect(stats['Model Beta'].losses).toBe(1);
    expect(stats['Model Gamma'].losses).toBe(2);

    const leaders = formatTopArenaLeaders(stats, 2);
    expect(leaders.map((l) => l.label)).toEqual(['Model Alpha', 'Model Beta']);

    clearArenaStats();
    expect(Object.keys(readArenaStats())).toHaveLength(0);
  });
});
