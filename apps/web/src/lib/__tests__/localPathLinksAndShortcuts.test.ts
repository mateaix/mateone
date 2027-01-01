import { describe, expect, it } from 'vitest';
import {
  matchAttachmentFallbackPath,
  normalizePosixSegments,
  normalizeWorkspaceRelativePath,
  resolveAbsolutePath,
} from '../localPathLinks';
import { resolveWorkspaceShortcutAction } from '../../features/workspace/useWorkspaceShortcuts';

describe('localPathLinks normalization', () => {
  it('collapses dot, parent, and duplicate slashes across absolute and relative paths', () => {
    expect(normalizePosixSegments('./apps/web/../web//src/App.tsx')).toBe('apps/web/src/App.tsx');
    expect(normalizePosixSegments('/repo/a/b/../c/./d.ts')).toBe('/repo/a/c/d.ts');
    expect(normalizePosixSegments('../shared/util.ts')).toBe('../shared/util.ts');
    expect(normalizeWorkspaceRelativePath('/repo/apps/../apps/web/src/main.tsx', '/repo')).toBe(
      'apps/web/src/main.tsx',
    );
    expect(resolveAbsolutePath('./src/../src/index.ts', '/repo')).toBe('/repo/src/index.ts');
  });

  it('matches relative paths against attached files and unique basename fallback', () => {
    const attachments = ['/repo/apps/web/src/App.tsx', '/repo/docs/guide.md'];
    expect(
      matchAttachmentFallbackPath('./apps/web/../web/src/App.tsx', '/repo', attachments),
    ).toBe('/repo/apps/web/src/App.tsx');
    expect(matchAttachmentFallbackPath('guide.md', '/repo', attachments)).toBe(
      '/repo/docs/guide.md',
    );
    expect(matchAttachmentFallbackPath('missing.rs', '/repo', attachments)).toBeNull();
  });
});

describe('resolveWorkspaceShortcutAction', () => {
  it('handles Cmd+\\ toggle, Cmd+W inspector close, and Escape stop-stream safely', () => {
    const base = { streaming: false, inspectorOpen: false, triggerActive: false, hasOpenDialog: false };

    expect(
      resolveWorkspaceShortcutAction({ key: '\\', metaKey: true, ctrlKey: false }, base),
    ).toBe('toggle-inspector');

    // Cmd+W closes inspector only when open and no dialog is active
    expect(
      resolveWorkspaceShortcutAction({ key: 'w', metaKey: true, ctrlKey: false }, base),
    ).toBeNull();
    expect(
      resolveWorkspaceShortcutAction(
        { key: 'w', metaKey: true, ctrlKey: false },
        { ...base, inspectorOpen: true },
      ),
    ).toBe('close-inspector');
    expect(
      resolveWorkspaceShortcutAction(
        { key: 'w', metaKey: true, ctrlKey: false },
        { ...base, inspectorOpen: true, hasOpenDialog: true },
      ),
    ).toBeNull();

    // Escape stops stream only when streaming and not composing / popover / dialog
    expect(
      resolveWorkspaceShortcutAction(
        { key: 'Escape', metaKey: false, ctrlKey: false },
        { ...base, streaming: true },
      ),
    ).toBe('stop-stream');
    expect(
      resolveWorkspaceShortcutAction(
        { key: 'Escape', metaKey: false, ctrlKey: false, isComposing: true },
        { ...base, streaming: true },
      ),
    ).toBeNull();
    expect(
      resolveWorkspaceShortcutAction(
        { key: 'Escape', metaKey: false, ctrlKey: false },
        { ...base, streaming: true, triggerActive: true },
      ),
    ).toBeNull();
  });
});
