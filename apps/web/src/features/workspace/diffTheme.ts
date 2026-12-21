export type DiffBadgeKind = 'created' | 'added' | 'deleted' | 'modified' | 'renamed';

export interface DiffBadgeTokens {
  tag: 'A' | 'D' | 'M' | 'R';
  backgroundColor: string;
  color: string;
}

export function getDiffFileBadgeTokens(kind: DiffBadgeKind): DiffBadgeTokens {
  switch (kind) {
    case 'created':
    case 'added':
      return {
        tag: 'A',
        backgroundColor: 'var(--mo-diff-badge-add-bg)',
        color: 'var(--mo-diff-badge-add-fg)',
      };
    case 'deleted':
      return {
        tag: 'D',
        backgroundColor: 'var(--mo-diff-badge-del-bg)',
        color: 'var(--mo-diff-badge-del-fg)',
      };
    case 'renamed':
      return {
        tag: 'R',
        backgroundColor: 'var(--mo-diff-hunk-bg)',
        color: 'var(--mo-diff-hunk-fg)',
      };
    default:
      return {
        tag: 'M',
        backgroundColor: 'var(--mo-diff-badge-mod-bg)',
        color: 'var(--mo-diff-badge-mod-fg)',
      };
  }
}

export function getDiffLineTone(kind: 'added' | 'removed' | 'context' | 'meta'): {
  rowBg: string;
  gutterBg: string;
  accentFg: string;
  textFg: string;
  prefix: '+' | '-' | ' ';
} {
  if (kind === 'added') {
    return {
      rowBg: 'var(--mo-diff-add-bg)',
      gutterBg: 'var(--mo-diff-add-gutter-bg)',
      accentFg: 'var(--mo-diff-add-fg)',
      textFg: 'var(--mo-diff-add-text)',
      prefix: '+',
    };
  }
  if (kind === 'removed') {
    return {
      rowBg: 'var(--mo-diff-del-bg)',
      gutterBg: 'var(--mo-diff-del-gutter-bg)',
      accentFg: 'var(--mo-diff-del-fg)',
      textFg: 'var(--mo-diff-del-text)',
      prefix: '-',
    };
  }
  return {
    rowBg: 'transparent',
    gutterBg: 'transparent',
    accentFg: 'var(--mo-fg-muted)',
    textFg: kind === 'meta' ? 'var(--mo-fg-muted)' : 'var(--mo-fg-primary)',
    prefix: ' ',
  };
}
