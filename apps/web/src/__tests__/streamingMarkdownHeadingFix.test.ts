import { describe, expect, it } from 'vitest';
import { normalizeInlineMarkdownHeadings } from '../lib/streamingMarkdown';

describe('normalizeInlineMarkdownHeadings', () => {
  it('splits CJK narration glued to ATX headings', () => {
    expect(
      normalizeInlineMarkdownHeadings('说明这些保护在哪一层生效。# DeskDive 项目架构与源码深度解构'),
    ).toBe('说明这些保护在哪一层生效。\n\n# DeskDive 项目架构与源码深度解构');
  });

  it('splits ASCII sentence punctuation glued to ATX headings', () => {
    expect(normalizeInlineMarkdownHeadings('Done.## Summary')).toBe('Done.\n\n## Summary');
    expect(normalizeInlineMarkdownHeadings('Ready!### Next Steps')).toBe('Ready!\n\n### Next Steps');
    expect(normalizeInlineMarkdownHeadings('Note:#### Details')).toBe('Note:\n\n#### Details');
  });

  it('preserves inline code, fenced code blocks, file anchors, and decimals', () => {
    expect(normalizeInlineMarkdownHeadings('`a.# b`')).toBe('`a.# b`');
    expect(normalizeInlineMarkdownHeadings('See src/models/decider/mod.rs#L29')).toBe(
      'See src/models/decider/mod.rs#L29',
    );
    expect(normalizeInlineMarkdownHeadings('Use C# for Unity')).toBe('Use C# for Unity');
    expect(normalizeInlineMarkdownHeadings('Version v1.0.# not heading')).toBe(
      'Version v1.0.# not heading',
    );
    expect(normalizeInlineMarkdownHeadings('URL https://a.com/x.#anchor')).toBe(
      'URL https://a.com/x.#anchor',
    );

    const fenced = '```txt\n生效。# Not a heading\n```';
    expect(normalizeInlineMarkdownHeadings(fenced)).toBe(fenced);
  });
});
