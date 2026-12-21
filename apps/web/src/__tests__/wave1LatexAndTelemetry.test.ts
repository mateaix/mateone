import { describe, expect, it } from 'vitest';
import {
  normalizeBareLatexMath,
  splitStreamingMarkdownChunks,
} from '../lib/streamingMarkdown';
import { estimateSessionContextUsage } from '../features/workspace/contextCompaction';
import { shouldShowFreeLocalPill } from '../features/workspace/WorkspaceComposer';
import { formatAssistantUsageMetaLabel } from '../features/workspace/MessageActionBar';

describe('normalizeBareLatexMath', () => {
  it('converts multiline and single-line \\[...\\] blocks into $$ display math', () => {
    const input = [
      '效率公式：',
      '\\[',
      '\\frac{1}{3} - \\frac{1}{6} = \\frac{1}{6}',
      '\\]',
      '结果：\\[ t = 6 \\text{ 小时} \\]',
    ].join('\n');

    const out = normalizeBareLatexMath(input);
    expect(out).toContain('$$\n\\frac{1}{3} - \\frac{1}{6} = \\frac{1}{6}\n$$');
    expect(out).toContain('$$\nt = 6 \\text{ 小时}\n$$');
    expect(out).not.toContain('\\[');
    expect(out).not.toContain('\\]');
  });

  it('trims edge spaces inside inline \\(...\\) and leaves fenced code untouched', () => {
    const input = '解为 \\( x + 1 = 7 \\)\n```tex\n\\[ \\frac{1}{2} \\]\n```';
    const out = normalizeBareLatexMath(input);
    expect(out).toContain('解为 $x + 1 = 7$');
    expect(out).toContain('```tex\n\\[ \\frac{1}{2} \\]\n```');
  });
});

describe('splitStreamingMarkdownChunks with bracket display math', () => {
  it('never splits a multiline \\[...\\] block containing blank lines across chunks', () => {
    const input = '前文\n\n\\[\na = 1\n\nb = 2\n\\]\n\n后文';
    const chunks = splitStreamingMarkdownChunks(input);
    const all = [...chunks.stableChunks, chunks.activeTail];
    expect(all.some((c) => c.includes('\\[\n') && c.includes('\n\\]'))).toBe(true);
  });
});

describe('estimateSessionContextUsage with real usageJson', () => {
  it('uses reported provider tokens plus trailing messages', () => {
    const usage = estimateSessionContextUsage([
      { role: 'user', contentText: 'hi', usageJson: null },
      {
        role: 'assistant',
        contentText: 'ok',
        usageJson: JSON.stringify({ inputTokens: 17000, outputTokens: 200 }),
      },
      { role: 'user', contentText: 'next', usageJson: null },
    ]);
    expect(usage.estimatedTokens).toBeGreaterThanOrEqual(17200);
    expect(usage.percent).toBeGreaterThanOrEqual(13);
  });

  it('shows at least 1% when a session has messages', () => {
    const usage = estimateSessionContextUsage([
      { role: 'user', contentText: '你好', usageJson: null },
    ]);
    expect(usage.percent).toBeGreaterThanOrEqual(1);
  });
});

describe('shouldShowFreeLocalPill', () => {
  it('hides free-local pill for paid Magpie models and shows it for Ollama', () => {
    expect(
      shouldShowFreeLocalPill({
        hasCliSelection: false,
        compareMode: false,
        modelSelection: 'local::magpie::codex/gpt-6.3-astra',
        selectedPriceTier: '$$$',
      }),
    ).toBe(false);
    expect(
      shouldShowFreeLocalPill({
        hasCliSelection: false,
        compareMode: false,
        modelSelection: 'local::ollama::gemma4:latest',
        selectedPriceTier: 'Free',
      }),
    ).toBe(true);
  });
});

describe('formatAssistantUsageMetaLabel', () => {
  it('includes model name alongside tokens or cost for mixed-engine threads', () => {
    expect(
      formatAssistantUsageMetaLabel({
        live: true,
        fallbackLabel: 'Fallback',
        shortModel: 'Gemma 4',
        costUsd: 0,
        totalTokens: 46,
      }),
    ).toBe('Gemma 4 · 46 tokens');
    expect(
      formatAssistantUsageMetaLabel({
        live: true,
        fallbackLabel: 'Fallback',
        shortModel: 'GPT-6.2 Sol',
        costUsd: 0.03,
        totalTokens: 120,
      }),
    ).toBe('GPT-6.2 Sol · $0.03');
  });
});
