import { describe, expect, it } from 'vitest';
import { getDiffFileBadgeTokens, getDiffLineTone } from '../features/workspace/diffTheme';

describe('diffTheme semantic token helpers', () => {
  it('maps file kinds to theme-aware CSS badge tokens', () => {
    expect(getDiffFileBadgeTokens('created')).toEqual({
      tag: 'A',
      backgroundColor: 'var(--mo-diff-badge-add-bg)',
      color: 'var(--mo-diff-badge-add-fg)',
    });
    expect(getDiffFileBadgeTokens('added')).toEqual({
      tag: 'A',
      backgroundColor: 'var(--mo-diff-badge-add-bg)',
      color: 'var(--mo-diff-badge-add-fg)',
    });
    expect(getDiffFileBadgeTokens('deleted')).toEqual({
      tag: 'D',
      backgroundColor: 'var(--mo-diff-badge-del-bg)',
      color: 'var(--mo-diff-badge-del-fg)',
    });
    expect(getDiffFileBadgeTokens('renamed')).toEqual({
      tag: 'R',
      backgroundColor: 'var(--mo-diff-hunk-bg)',
      color: 'var(--mo-diff-hunk-fg)',
    });
    expect(getDiffFileBadgeTokens('modified')).toEqual({
      tag: 'M',
      backgroundColor: 'var(--mo-diff-badge-mod-bg)',
      color: 'var(--mo-diff-badge-mod-fg)',
    });
  });

  it('maps diff line kinds to separate row, gutter, accent, and high-contrast text tokens', () => {
    expect(getDiffLineTone('added')).toEqual({
      rowBg: 'var(--mo-diff-add-bg)',
      gutterBg: 'var(--mo-diff-add-gutter-bg)',
      accentFg: 'var(--mo-diff-add-fg)',
      textFg: 'var(--mo-diff-add-text)',
      prefix: '+',
    });
    expect(getDiffLineTone('removed')).toEqual({
      rowBg: 'var(--mo-diff-del-bg)',
      gutterBg: 'var(--mo-diff-del-gutter-bg)',
      accentFg: 'var(--mo-diff-del-fg)',
      textFg: 'var(--mo-diff-del-text)',
      prefix: '-',
    });
    expect(getDiffLineTone('context')).toEqual({
      rowBg: 'transparent',
      gutterBg: 'transparent',
      accentFg: 'var(--mo-fg-muted)',
      textFg: 'var(--mo-fg-primary)',
      prefix: ' ',
    });
    expect(getDiffLineTone('meta')).toEqual({
      rowBg: 'transparent',
      gutterBg: 'transparent',
      accentFg: 'var(--mo-fg-muted)',
      textFg: 'var(--mo-fg-muted)',
      prefix: ' ',
    });
  });
});
