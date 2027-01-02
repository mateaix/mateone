import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearDraftForImage,
  countAnnotatedImages,
  getDraftForImage,
  getImageDraftKey,
  saveDraftForImage,
  type ImageAnnotationDraft,
} from '../features/workspace/lightboxGalleryStore';
import {
  clearToolchainInstallNotice,
  getToolchainInstallSnapshot,
  resetToolchainInstallStore,
  startToolchainInstall,
  subscribeToolchainInstallStore,
} from '../features/settings/toolchainInstallStore';
import {
  confirmNavigationIfDirty,
  getActiveDirtyGuardMessage,
  registerDirtyFormGuard,
  resetDirtyFormGuards,
} from '../lib/unsavedChangesGuard';
import { computeCompactionSavings } from '../features/workspace/contextCompaction';
import type { AnnotationStroke } from '../features/workspace/imageAnnotation';

const makeStroke = (id: string): AnnotationStroke => ({
  id,
  tool: 'rect',
  color: '#ef4444',
  width: 3,
  points: [
    { x: 0.1, y: 0.1 },
    { x: 0.4, y: 0.4 },
  ],
});

describe('lightboxGalleryStore', () => {
  it('isolates annotation drafts per image across gallery navigation', () => {
    const keyA = getImageDraftKey({ src: 'data:image/png;base64,AAA' }, 0);
    const keyB = getImageDraftKey({ src: 'data:image/png;base64,BBB' }, 1);
    let drafts: Record<string, ImageAnnotationDraft> = {};

    drafts = saveDraftForImage(drafts, keyA, {
      strokes: [makeStroke('s1')],
      redoStack: [makeStroke('r1')],
    });
    drafts = saveDraftForImage(drafts, keyB, {
      strokes: [makeStroke('s2'), makeStroke('s3')],
      redoStack: [],
    });

    expect(countAnnotatedImages(drafts)).toBe(2);
    expect(getDraftForImage(drafts, keyA).strokes.map((s) => s.id)).toEqual(['s1']);
    expect(getDraftForImage(drafts, keyA).redoStack.map((s) => s.id)).toEqual(['r1']);
    expect(getDraftForImage(drafts, keyB).strokes.map((s) => s.id)).toEqual(['s2', 's3']);

    drafts = clearDraftForImage(drafts, keyA);
    expect(countAnnotatedImages(drafts)).toBe(1);
    expect(getDraftForImage(drafts, keyA).strokes).toEqual([]);
    expect(getDraftForImage(drafts, keyB).strokes).toHaveLength(2);
  });

  it('omits empty entries when saving cleared drafts', () => {
    const key = getImageDraftKey({ src: 'data:image/png;base64,CCC' }, 0);
    const initial = saveDraftForImage({}, key, { strokes: [makeStroke('s1')], redoStack: [] });
    const cleared = saveDraftForImage(initial, key, { strokes: [], redoStack: [] });
    expect(Object.keys(cleared)).toEqual([]);
  });
});

describe('toolchainInstallStore', () => {
  beforeEach(() => {
    resetToolchainInstallStore();
  });

  it('persists progress and final result across subscribers and dedupes concurrent installs', async () => {
    let resolveInstall!: (v: { ok: boolean }) => void;
    const installFn = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveInstall = resolve;
        }),
    );
    const fetchFn = vi.fn(async () => ({ items: [] }));

    const listener = vi.fn();
    const unsub = subscribeToolchainInstallStore(listener);

    const p1 = startToolchainInstall({
      id: 'node',
      name: 'Node.js',
      okText: 'Installed Node.js',
      failedText: 'Failed Node.js',
      installFn: installFn as never,
      fetchFn: fetchFn as never,
    });
    const p2 = startToolchainInstall({
      id: 'node',
      name: 'Node.js',
      okText: 'Installed Node.js',
      failedText: 'Failed Node.js',
      installFn: installFn as never,
      fetchFn: fetchFn as never,
    });

    expect(await p2).toBe(false);
    expect(installFn).toHaveBeenCalledTimes(1);
    expect(getToolchainInstallSnapshot().installing.node?.name).toBe('Node.js');

    // Simulate navigating away and remounting later
    unsub();
    resolveInstall({ ok: true });
    expect(await p1).toBe(true);

    const after = getToolchainInstallSnapshot();
    expect(after.installing.node).toBeUndefined();
    expect(after.notice).toMatchObject({ id: 'node', kind: 'ok', text: 'Installed Node.js' });
    expect(after.report).toEqual({ items: [] });

    clearToolchainInstallNotice();
    expect(getToolchainInstallSnapshot().notice).toBeNull();
  });
});

describe('unsavedChangesGuard', () => {
  beforeEach(() => {
    resetDirtyFormGuards();
  });

  it('prompts only when a registered guard reports dirty and stops after unregister', () => {
    let dirty = false;
    const unregister = registerDirtyFormGuard(
      'settings',
      () => dirty,
      'Unsaved changes',
    );

    expect(getActiveDirtyGuardMessage()).toBeNull();
    expect(confirmNavigationIfDirty(() => false)).toBe(true);

    dirty = true;
    expect(getActiveDirtyGuardMessage()).toBe('Unsaved changes');
    expect(confirmNavigationIfDirty(() => false)).toBe(false);
    expect(confirmNavigationIfDirty(() => true)).toBe(true);

    unregister();
    expect(getActiveDirtyGuardMessage()).toBeNull();
    expect(confirmNavigationIfDirty(() => false)).toBe(true);
  });
});

describe('computeCompactionSavings', () => {
  it('computes saved tokens and percent cleanly for positive, empty, and oversize cases', () => {
    const normal = computeCompactionSavings(10_000, 'a'.repeat(800));
    expect(normal).toEqual({
      estimatedTokensAfter: 200,
      savedTokens: 9_800,
      savedPercent: 98,
    });

    expect(computeCompactionSavings(0, '')).toEqual({
      estimatedTokensAfter: 0,
      savedTokens: 0,
      savedPercent: 0,
    });

    expect(computeCompactionSavings(100, 'x'.repeat(2000))).toEqual({
      estimatedTokensAfter: 100,
      savedTokens: 0,
      savedPercent: 0,
    });
  });
});
