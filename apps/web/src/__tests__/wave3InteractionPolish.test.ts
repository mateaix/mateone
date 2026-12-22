import { describe, expect, it } from 'vitest';
import {
  countDisplayUserLines,
  estimateVisualLines,
} from '../features/workspace/CollapsibleUserMessage';
import { formatQuotePreviewText } from '../features/workspace/quoteFormatting';
import { deriveEditedSessionTitle } from '../features/workspace/sessionBranching';

describe('Wave 3 interaction polish helpers', () => {
  it('derives clean edited session titles capped at 60 chars', () => {
    expect(deriveEditedSessionTitle('  用一句话解释\n  Rust 借用检查器  ')).toBe(
      '用一句话解释 Rust 借用检查器',
    );
    const long = `Title ${'x'.repeat(80)}`;
    expect(deriveEditedSessionTitle(long)).toHaveLength(60);
  });

  it('uses exact logical line count for multiline user messages instead of 2x visual overestimate', () => {
    const logLines = Array.from(
      { length: 68 },
      (_, idx) => `2026-12-21T00:00:${String(idx % 60).padStart(2, '0')}Z INFO worker=core req_${idx} completed cleanly with status=200`,
    ).join('\n');
    expect(estimateVisualLines(logLines)).toBeGreaterThan(68);
    expect(countDisplayUserLines(logLines)).toBe(68);

    const singleLongLine = 'Rust ownership prevents data races at compile time. '.repeat(4).trim();
    expect(countDisplayUserLines(singleLongLine)).toBe(estimateVisualLines(singleLongLine));
  });

  it('strips raw Markdown markup from quote previews cleanly', () => {
    const raw = [
      '## **核心结论**',
      '> __唯一所有权__ 与 *借用检查* 避免 ~~悬挂指针~~',
      '参考 [`std::sync::Mutex`](https://doc.rust-lang.org) 实现。',
    ].join('\n');
    const cleaned = formatQuotePreviewText(raw);
    expect(cleaned).toBe(
      '核心结论\n唯一所有权 与 借用检查 避免 悬挂指针\n参考 std::sync::Mutex 实现。',
    );
    expect(cleaned).not.toContain('**');
    expect(cleaned).not.toContain('__');
    expect(cleaned).not.toContain('`');
    expect(cleaned).not.toContain('https://');
  });
});
