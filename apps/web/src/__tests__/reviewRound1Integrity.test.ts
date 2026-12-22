import { describe, expect, it } from 'vitest';
import {
  buildCompactedContextDigest,
  stripReasoningTags,
} from '../features/workspace/contextCompaction';
import { formatQuotePreviewText } from '../features/workspace/quoteFormatting';
import {
  normalizeBareLatexMath,
  repairStreamingMarkdown,
  splitStreamingMarkdownChunks,
} from '../lib/streamingMarkdown';

describe('Review Round 1: compaction, quotes, and streaming markdown integrity', () => {
  it('strips closed and unclosed reasoning tags from compacted digests in zh-CN and en', () => {
    expect(stripReasoningTags('<think>internal plan</think>\nFinal answer')).toBe('Final answer');
    expect(stripReasoningTags('<thinking>draft</thinking>Done\n<think>unclosed tail')).toBe('Done');

    const msgs = [
      { role: 'user' as const, contentText: 'Explain TCP handshake' },
      {
        role: 'assistant' as const,
        contentText: [
          '<think>',
          '## Hidden Scratch Heading',
          'Should ignore apps/web/src/secret.ts',
          '</think>',
          '## TCP Three-Way Handshake',
          'Verified in apps/web/src/net/tcp.ts.',
        ].join('\n'),
      },
    ];

    const zhDigest = buildCompactedContextDigest(msgs, '保留要点', 'zh-CN');
    expect(zhDigest).toContain('TCP Three-Way Handshake');
    expect(zhDigest).toContain('apps/web/src/net/tcp.ts');
    expect(zhDigest).not.toContain('<think>');
    expect(zhDigest).not.toContain('Hidden Scratch Heading');
    expect(zhDigest).not.toContain('secret.ts');
    expect(zhDigest).toContain('- 助手: ## TCP Three-Way Handshake Verified in apps/web/src/net/tcp.ts.');

    const enDigest = buildCompactedContextDigest(
      [
        { role: 'user' as const, contentText: 'Check state' },
        { role: 'assistant' as const, contentText: 'Summary ready <think>unfinished reasoning' },
      ],
      undefined,
      'en',
    );
    expect(enDigest).toContain('- Assistant: Summary ready');
    expect(enDigest).not.toContain('<think>');
    expect(enDigest).not.toContain('unfinished reasoning');
  });

  it('strips reasoning tags and fenced code delimiter lines from quote previews', () => {
    const raw = [
      '<think>secret chain of thought</think>',
      '### Key Point',
      '',
      '',
      '```ts',
      'const value = 42;',
      '```',
      '',
      '',
      'See [docs](https://example.com) for `details`.',
    ].join('\n');

    const formatted = formatQuotePreviewText(raw);
    expect(formatted).not.toContain('<think>');
    expect(formatted).not.toContain('```');
    expect(formatted).toContain('Key Point');
    expect(formatted).toContain('const value = 42;');
    expect(formatted).toContain('See docs for details.');
    expect(formatted).not.toMatch(/\n{3,}/);
  });

  it('keeps mixed $$ / \\] math blocks intact and normalizes CRLF cleanly', () => {
    const mixed = [
      'Intro paragraph',
      '',
      '$$',
      'a = \\left\\{ x \\in \\mathbb{R} \\right\\] ',
      '',
      'b = 2',
      '$$',
      '',
      'After math',
    ].join('\r\n');

    const chunks = splitStreamingMarkdownChunks(mixed);
    expect(chunks.stableChunks).toHaveLength(2);
    expect(chunks.stableChunks[0]).toBe('Intro paragraph');
    expect(chunks.stableChunks[1]).toContain('b = 2');
    expect(chunks.activeTail).toBe('After math');

    const crlfBracket = 'Before\r\n\\[\r\nx + y = z\r\n\\]\r\nAfter';
    expect(normalizeBareLatexMath(crlfBracket)).toBe('Before\n\n$$\nx + y = z\n$$\n\nAfter');

    const crlfOpenFence = '```ts\r\nconst x = 1;';
    expect(repairStreamingMarkdown(crlfOpenFence)).toBe('```ts\nconst x = 1;\n```');
  });
});
