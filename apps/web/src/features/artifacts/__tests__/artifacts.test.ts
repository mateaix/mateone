import { describe, expect, it } from 'vitest';
import {
  formatArtifactBytes,
  formatTitledShareLink,
  is3dKind,
  resolveArtifactPreviewUrl,
  resolveBlobUrl,
  resolveExportUrl,
} from '../artifactsApi';
import studioSource from '../ArtifactStudioView.tsx?raw';
import hubSource from '../ArtifactsView.tsx?raw';
import diffPanelSource from '../ArtifactSourceDiffPanel.tsx?raw';
import appTsxSrc from '../../../App.tsx?raw';

describe('artifactsApi helpers', () => {
  it('formats artifact bytes compactly', () => {
    expect(formatArtifactBytes(0)).toBe('0 B');
    expect(formatArtifactBytes(512)).toBe('512 B');
    expect(formatArtifactBytes(2048)).toBe('2.0 KB');
    expect(formatArtifactBytes(2 * 1024 * 1024)).toBe('2.00 MB');
  });

  it('formats titled share links safely', () => {
    expect(formatTitledShareLink('Weekly Report', 'http://127.0.0.1:8082/s/abc/')).toBe(
      'Weekly Report http://127.0.0.1:8082/s/abc/',
    );
    expect(formatTitledShareLink('Untitled', 'http://127.0.0.1:8082/s/abc/')).toBe(
      'http://127.0.0.1:8082/s/abc/',
    );
  });

  it('identifies 3D artifact kinds correctly', () => {
    expect(is3dKind('blender')).toBe(true);
    expect(is3dKind('scene3d')).toBe(true);
    expect(is3dKind('data')).toBe(false);
    expect(is3dKind('web')).toBe(false);
  });

  it('builds sandbox preview, blob, and export URLs', () => {
    expect(resolveArtifactPreviewUrl('abc123', 2)).toContain('/a/abc123%402/');
    expect(resolveArtifactPreviewUrl('abc123')).toContain('/a/abc123/');
    expect(resolveBlobUrl('blob99')).toContain('/_blob/blob99');
    expect(resolveExportUrl('abc123', 'zip', 3)).toContain('/v1/artifacts/abc123/export/zip?version=3');
  });
});

describe('ArtifactStudioView sandbox security invariant', () => {
  it('never grants allow-same-origin to the preview iframe sandbox', () => {
    const sandboxMatch = studioSource.match(/sandbox="([^"]+)"/);
    expect(sandboxMatch).not.toBeNull();
    expect(sandboxMatch?.[1]).toContain('allow-scripts');
    expect(sandboxMatch?.[1]).not.toContain('allow-same-origin');
  });

  it('aligns Artifacts hub and studio top chrome with full-bleed Git/DB/SSH workbenches', () => {
    expect(appTsxSrc).toContain("'artifacts'");
    expect(hubSource).toContain('UiWorkbenchShell');
    expect(hubSource).toContain('artifacts-workbench-header');
    expect(hubSource).toContain('artifacts-nl-ask-bar');
    expect(hubSource).not.toContain('--mo-bg-app');

    expect(studioSource).toContain('artifact-studio-header');
    expect(studioSource).toContain('getMainHeaderLeftPaddingClass');
    expect(studioSource).toContain('ThemeLanguageControls');
    expect(studioSource).toContain('DesktopWindowControls');
    expect(studioSource).not.toContain('--mo-bg-app');
  });

  it('uses theme tokens instead of hardcoded dark slate gradients or neon cyan accents', () => {
    expect(hubSource).not.toContain('rgba(15,23,42');
    expect(hubSource).not.toContain('#38bdf8');
    expect(diffPanelSource).toContain('--mo-diff-add-bg');
    expect(diffPanelSource).toContain('--mo-diff-del-bg');
  });
});
