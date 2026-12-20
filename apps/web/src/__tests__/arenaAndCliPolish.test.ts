import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildArenaComparisonSummary,
  buildArenaMarkdownReport,
  buildPkPresetMatchups,
  computeLineDiff,
  computeSlotMetrics,
  detectFasterSide,
  formatSlotCost,
} from '../features/workspace/arenaMetrics';
import {
  clearArenaStats,
  formatTopArenaLeaders,
  readArenaStats,
  recordArenaTie,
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

  it('tracks ties alongside wins/losses and ignores identical labels', () => {
    recordArenaWin('Model A', 'Model B');
    recordArenaTie('Model A', 'Model B');
    recordArenaTie('Model A', 'Model A');
    const stats = readArenaStats();
    expect(stats['Model A'].wins).toBe(1);
    expect(stats['Model A'].ties).toBe(1);
    expect(stats['Model B'].losses).toBe(1);
    expect(stats['Model B'].ties).toBe(1);
  });
});

describe('arena Round 2 helpers', () => {
  it('formats slot costs for paid and local free engines', () => {
    expect(formatSlotCost(1250, 'magpie-router')).toBe('$0.0013');
    expect(formatSlotCost(40, 'magpie-router')).toBe('<$0.0001');
    expect(formatSlotCost(25000, 'cloud')).toBe('$0.025');
    expect(formatSlotCost(0, 'ollama', '免费')).toBe('免费');
    expect(formatSlotCost(null, 'local-cli/codex')).toBeNull();
  });

  it('builds Markdown comparison reports respecting blind mode and verdict', () => {
    const normal = buildArenaMarkdownReport({
      prompt: 'Compare quicksort and mergesort',
      left: {
        label: 'Gemma 4',
        buffer: 'line1\nleft',
        latencyMs: 500,
        inputTokens: 10,
        outputTokens: 50,
        engine: 'ollama',
      },
      right: {
        label: 'GPT-6.3',
        buffer: 'line1\nright',
        latencyMs: 1000,
        inputTokens: 10,
        outputTokens: 100,
        costUsdMicros: 2000,
        engine: 'magpie-router',
      },
      verdictLabel: 'Consensus Verdict',
      verdictText: 'Use mergesort for stability.',
    });
    expect(normal).toContain('A · Gemma 4');
    expect(normal).toContain('B · GPT-6.3');
    expect(normal).toContain('**50%**');
    expect(normal).toContain('100 tok/s');
    expect(normal).toContain('Free');
    expect(normal).toContain('$0.0020');
    expect(normal).toContain('## Consensus Verdict');

    const blind = buildArenaMarkdownReport({
      prompt: 'Test prompt',
      left: { label: 'Secret A', buffer: 'a', latencyMs: 100, inputTokens: 1, outputTokens: 2 },
      right: { label: 'Secret B', buffer: 'b', latencyMs: 200, inputTokens: 1, outputTokens: 2 },
      blindMode: true,
      blindLabelA: 'Blind A',
      blindLabelB: 'Blind B',
    });
    expect(blind).not.toContain('Secret A');
    expect(blind).not.toContain('Secret B');
    expect(blind).toContain('A · Blind A');
    expect(blind).toContain('B · Blind B');
  });

  it('builds distinct quick PK matchup presets from available options', () => {
    const presets = buildPkPresetMatchups([
      { value: 'auto', label: 'Auto' },
      { value: 'local::ollama::gemma4', label: 'Ollama Gemma 4' },
      { value: 'cloud::gpt-5', label: 'GPT-5' },
      { value: 'cli::codex', label: 'Codex CLI' },
      { value: 'cli::aider', label: 'Aider CLI' },
    ]);
    expect(presets).toEqual([
      { id: 'local-vs-cloud', left: 'local::ollama::gemma4', right: 'cloud::gpt-5' },
      { id: 'model-vs-cli', left: 'local::ollama::gemma4', right: 'cli::codex' },
      { id: 'cli-vs-cli', left: 'cli::codex', right: 'cli::aider' },
    ]);

    const sparse = buildPkPresetMatchups([{ value: 'cloud::only', label: 'Only Cloud' }]);
    expect(sparse).toEqual([]);
  });

  it('computes arena comparison summary delta, ratio, similarity, and tokens', () => {
    const base = { streaming: false, error: null, inputTokens: 10 };
    const s = buildArenaComparisonSummary(
      { ...base, latencyMs: 1000, outputTokens: 40, buffer: 'a\nb' },
      { ...base, latencyMs: 2500, outputTokens: 80, buffer: 'a\nc' },
    );
    expect(s.fasterSide).toBe('left');
    expect(s.latencyDeltaMs).toBe(1500);
    expect(s.speedRatio).toBe(2.5);
    expect(s.similarityPct).toBe(50);
    expect(s.leftTokens).toBe(40);
    expect(s.rightTokens).toBe(80);

    const incomplete = buildArenaComparisonSummary(
      { ...base, streaming: true, latencyMs: null, outputTokens: 0, buffer: '' },
      { ...base, latencyMs: 1000, outputTokens: 10, buffer: 'done' },
    );
    expect(incomplete.fasterSide).toBeNull();
    expect(incomplete.latencyDeltaMs).toBeNull();
    expect(incomplete.speedRatio).toBeNull();
  });
});
