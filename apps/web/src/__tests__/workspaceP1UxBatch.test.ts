import { describe, expect, it } from 'vitest';
import {
  buildArrowHeadPoints,
  buildSvgPathFromPoints,
  normalizePoint,
} from '../features/workspace/imageAnnotation';
import {
  escapeMarkdownAttachmentName,
  extractShareableAttachmentNames,
  extractShareableMessageText,
  formatMessagesAsMarkdown,
  wrapTextLines,
} from '../features/workspace/messageShareExport';
import { sanitizeSvgMarkup } from '../lib/svgSanitizer';

describe('imageAnnotation pure helpers', () => {
  it('clamps normalized coordinates to [0, 1]', () => {
    expect(normalizePoint(150, 50, { left: 100, top: 0, width: 100, height: 200 })).toEqual({
      x: 0.5,
      y: 0.25,
    });
    expect(normalizePoint(-10, 500, { left: 0, top: 0, width: 100, height: 100 })).toEqual({
      x: 0,
      y: 1,
    });
    expect(normalizePoint(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual({
      x: 0,
      y: 0,
    });
  });

  it('computes arrowhead wing points and handles zero-length vectors', () => {
    expect(buildArrowHeadPoints({ x: 10, y: 10 }, { x: 10, y: 10 }, 12)).toEqual([
      { x: 10, y: 10 },
      { x: 10, y: 10 },
    ]);
    const [p1, p2] = buildArrowHeadPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, 20);
    expect(p1.x).toBeLessThan(100);
    expect(p2.x).toBeLessThan(100);
    expect(p1.y).toBeGreaterThan(0);
    expect(p2.y).toBeLessThan(0);
  });

  it('builds valid SVG path commands', () => {
    expect(buildSvgPathFromPoints([], 100, 100)).toBe('');
    expect(
      buildSvgPathFromPoints(
        [
          { x: 0, y: 0.5 },
          { x: 1, y: 0.5 },
        ],
        200,
        100,
      ),
    ).toBe('M 0.0 50.0 L 200.0 50.0');
  });
});

describe('messageShareExport pure helpers', () => {
  it('strips internal tags and thinking blocks', () => {
    expect(
      extractShareableMessageText(
        'user',
        '<file path="a.ts">code</file>\n\nExplain this file',
      ),
    ).toBe('Explain this file');
    expect(
      extractShareableMessageText('assistant', '<think>reasoning</think>\n\nFinal answer'),
    ).toBe('Final answer');
  });

  it('formats selected messages as clean Markdown', () => {
    const md = formatMessagesAsMarkdown(
      [
        { id: '1', role: 'user', text: 'Hello' },
        { id: '2', role: 'assistant', text: 'World' },
      ],
      'Demo Session',
    );
    expect(md).toContain('# Demo Session');
    expect(md).toContain('### User\n\nHello');
    expect(md).toContain('---');
    expect(md).toContain('### Assistant\n\nWorld');
  });

  it('includes escaped attachment names in Markdown export and handles attachment-only messages', () => {
    const names = extractShareableAttachmentNames(
      'user',
      '<attached-file path="/tmp/a_b[1].md">content</attached-file>\n<pasted-text label="- note *1*">hi</pasted-text>\n\nSummarize',
    );
    expect(names).toEqual(['/tmp/a_b[1].md', '- note *1*']);
    expect(escapeMarkdownAttachmentName('- note *1*')).toBe('\\- note \\*1\\*');
    expect(escapeMarkdownAttachmentName('1. draft_[v2].md')).toBe('\\1. draft\\_\\[v2\\].md');

    const md = formatMessagesAsMarkdown(
      [
        { id: 'u1', role: 'user', text: 'Summarize', attachmentNames: names },
        { id: 'u2', role: 'user', text: '', attachmentNames: ['diagram.png'] },
      ],
      'Attachments Demo',
    );
    expect(md).toContain('Attachments: /tmp/a\\_b\\[1\\].md, \\- note \\*1\\*');
    expect(md).toContain('### User\n\nAttachments: diagram.png');
    expect(md).not.toContain('_(empty)_');
  });

  it('wraps ASCII and CJK lines by display width units', () => {
    expect(wrapTextLines('abcdef', 10)).toEqual(['abcdef']);
    const wrappedCjk = wrapTextLines('你好世界测试换行效果', 8);
    expect(wrappedCjk.length).toBeGreaterThanOrEqual(2);
    expect(wrappedCjk[0]).toBe('你好世界');
    expect(wrapTextLines('a\n\nb', 10)).toEqual(['a', '', 'b']);
  });
});

describe('svgSanitizer', () => {
  it('keeps clean SVG and strips dangerous tags, handlers, and unsafe URLs', () => {
    expect(sanitizeSvgMarkup('not an svg')).toBeNull();
    const dirty = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onload="alert(1)">
        <script>alert('xss')</script>
        <foreignObject width="10" height="10"><div>hi</div></foreignObject>
        <a href="javascript:alert(2)"><rect width="10" height="10" onclick="evil()"/></a>
      </svg>
    `;
    const clean = sanitizeSvgMarkup(dirty);
    expect(clean).not.toBeNull();
    expect(clean).toContain('<rect');
    expect(clean).not.toMatch(/<script/i);
    expect(clean).not.toMatch(/<foreignObject/i);
    expect(clean).not.toMatch(/onload=/i);
    expect(clean).not.toMatch(/onclick=/i);
    expect(clean).not.toMatch(/javascript:/i);
  });
});
