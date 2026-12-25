import { describe, expect, it } from 'vitest';
import {
  normalizeInlineMarkdownHeadings,
  unwrapWholeMarkdownDocumentFence,
} from '../lib/streamingMarkdown';

describe('unwrapWholeMarkdownDocumentFence', () => {
  it('unwraps a whole SOP document wrapped in a markdown fence', () => {
    const sop = '# 客户线上故障分级与升级 SOP\n\n| 级别 | 响应 |\n| --- | --- |\n| P0 | 5 分钟 |';
    expect(unwrapWholeMarkdownDocumentFence(`\`\`\`markdown\n${sop}\n\`\`\``)).toBe(sop);
  });

  it('unwraps a 4-backtick outer md fence while preserving nested code blocks', () => {
    const inner = '# 复盘文档\n\n```excel\n=SUMIFS(C:C, A:A, "Q3")\n```\n\n- 核查 Q3 成本';
    expect(unwrapWholeMarkdownDocumentFence(`\`\`\`\`md\n${inner}\n\`\`\`\``)).toBe(inner);
  });

  it('unwraps an unclosed streaming markdown fence with document structure', () => {
    const inner = '# 项目计划\n\n- 第 1 周：需求确认';
    expect(unwrapWholeMarkdownDocumentFence(`\`\`\`markdown\n${inner}`)).toBe(inner);
  });

  it('preserves prose before/after a markdown fence, tiny demos, and non-markdown fences', () => {
    const withTrailing = '```markdown\n# Title\n\n- item\n```\n\n以上是正文。';
    expect(unwrapWholeMarkdownDocumentFence(withTrailing)).toBe(withTrailing);

    const withLeading = '如下：\n\n```markdown\n# Title\n\n- item\n```';
    expect(unwrapWholeMarkdownDocumentFence(withLeading)).toBe(withLeading);

    const tinyDemo = '```markdown\n**bold**\n```';
    expect(unwrapWholeMarkdownDocumentFence(tinyDemo)).toBe(tinyDemo);

    const htmlFence = '```html\n<!doctype html>\n<html><body>Hi</body></html>\n```';
    expect(unwrapWholeMarkdownDocumentFence(htmlFence)).toBe(htmlFence);

    const tsFence = '```ts\nconst x = 1;\n// comment\n```';
    expect(unwrapWholeMarkdownDocumentFence(tsFence)).toBe(tsFence);

    const appFence = '```mateone-app\n{"name":"合同审查"}\n```';
    expect(unwrapWholeMarkdownDocumentFence(appFence)).toBe(appFence);
  });
});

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
