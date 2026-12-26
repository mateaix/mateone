import { describe, expect, it } from 'vitest';
import {
  getBinaryFileLabel,
  getWorkspaceFilePreviewKind,
  isBinaryPreviewKind,
} from '../filePreviewKind';

describe('filePreviewKind', () => {
  it('classifies text/markup, images, 3D models, and binary deliverables', () => {
    expect(getWorkspaceFilePreviewKind('index.html')).toBe('html');
    expect(getWorkspaceFilePreviewKind('README.md')).toBe('md');
    expect(getWorkspaceFilePreviewKind('logo.svg')).toBe('svg');
    expect(getWorkspaceFilePreviewKind('renders/beijing_aerial.PNG')).toBe('image');
    expect(getWorkspaceFilePreviewKind('shots/dusk.webp')).toBe('image');
    expect(getWorkspaceFilePreviewKind('models/forbidden_city.glb')).toBe('model3d');
    expect(getWorkspaceFilePreviewKind('models/gate.gltf')).toBe('model3d');
    expect(getWorkspaceFilePreviewKind('models/courtyard.obj')).toBe('model3d');
    expect(getWorkspaceFilePreviewKind('scene/beijing.blend')).toBe('binary');
    expect(getWorkspaceFilePreviewKind('scene/demo.mp4')).toBe('binary');
    expect(getWorkspaceFilePreviewKind('scripts/build.py')).toBeNull();
  });

  it('distinguishes binary preview kinds and human labels', () => {
    expect(isBinaryPreviewKind('image')).toBe(true);
    expect(isBinaryPreviewKind('model3d')).toBe(true);
    expect(isBinaryPreviewKind('binary')).toBe(true);
    expect(isBinaryPreviewKind('html')).toBe(false);
    expect(isBinaryPreviewKind(null)).toBe(false);

    expect(getBinaryFileLabel('scene/beijing.blend')).toBe('Blender 3D');
    expect(getBinaryFileLabel('models/city.glb')).toBe('3D (GLB)');
    expect(getBinaryFileLabel('video/flythrough.mp4')).toBe('Video');
  });
});
