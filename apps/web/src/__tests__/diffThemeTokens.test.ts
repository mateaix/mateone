import { describe, expect, it } from 'vitest';
import richAnswerSrc from '../components/RichAnswerCard.tsx?raw';
import deliverableSrc from '../features/workspace/DeliverableArtifactCard.tsx?raw';
import { getDiffFileBadgeTokens, getDiffLineTone } from '../features/workspace/diffTheme';
import { THEME_PRESETS } from '../theme';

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

  it('registers eye-care green preset with balanced light contrast tokens', () => {
    const preset = THEME_PRESETS.find((p) => p.id === 'mateone-eyecare-green');
    expect(preset).toBeDefined();
    expect(preset?.appearance).toBe('light');
    expect(preset?.tokens.bgCanvas).toBe('#e3efe0');
    expect(preset?.tokens.accentPrimary).toBe('#2d7a4d');
    expect(preset?.tokens.sendBg).toBe('#235c3a');
  });

  it('uses unified Quiet Mineral & Ink semantic tokens across all 5 themes and inline chips', () => {
    expect(richAnswerSrc).not.toContain('#38bdf8');
    expect(richAnswerSrc).not.toContain('rgba(56,189,248');
    expect(richAnswerSrc).toContain('mo-chip-artifact');

    expect(deliverableSrc).not.toContain('#38bdf8');
    expect(deliverableSrc).not.toContain('rgba(56,189,248');
    expect(deliverableSrc).toContain('--mo-tone-accent-bg');

    const proc = (
      globalThis as unknown as {
        process?: {
          getBuiltinModule?: (id: string) => unknown;
        };
      }
    ).process;
    const fs = proc?.getBuiltinModule?.('node:fs') as
      | { readFileSync: (path: string, encoding: string) => string }
      | undefined;
    const urlMod = proc?.getBuiltinModule?.('node:url') as
      | { fileURLToPath: (url: URL) => string }
      | undefined;
    expect(fs, 'node:fs builtin should be available in Vitest').toBeDefined();
    expect(urlMod, 'node:url builtin should be available in Vitest').toBeDefined();
    const css = fs!.readFileSync(
      urlMod!.fileURLToPath(new URL('../styles/index.css', import.meta.url)),
      'utf8',
    );

    const selectors = [
      ':root[data-theme="dark"]',
      ':root[data-theme="light"]',
      ':root[data-theme-id="mateone-eyecare-green"]',
      ':root[data-theme-id="mateone-midnight-oled"]',
      ':root[data-theme-id="mateone-high-contrast-dark"]',
    ];
    const requiredTokens = [
      '--mo-tone-accent-fg',
      '--mo-tone-success-fg',
      '--mo-tone-warning-fg',
      '--mo-tone-danger-fg',
      '--mo-tone-violet-fg',
      '--mo-tone-info-fg',
      '--mo-chip-artifact-bg',
    ];

    for (const sel of selectors) {
      const idx = css.indexOf(sel);
      expect(idx, `missing selector ${sel}`).toBeGreaterThanOrEqual(0);
      const blockEnd = css.indexOf('}', idx);
      const block = css.slice(idx, blockEnd);
      for (const token of requiredTokens) {
        expect(block, `${sel} missing ${token}`).toContain(token);
      }
    }
  });
});
