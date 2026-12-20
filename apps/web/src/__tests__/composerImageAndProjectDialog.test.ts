import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildMultimodalChatContent,
  extractClipboardFiles,
  formatImageBytes,
  isImageFile,
  parseAttachedImagesFromPrompt,
  serializeAttachedImageTag,
  stripImageDataUrlsForCli,
} from '../features/workspace/composerImages';
import {
  addRecentWorkspaceRoot,
  filterWorkspaceRoots,
  getRecentWorkspaceRoots,
  removeRecentWorkspaceRoot,
} from '../features/workspace/ProjectFolderDialog';
import { parseUserDisplayParts } from '../features/workspace/workspaceTypes';

describe('composerImages', () => {
  it('detects image files and formats sizes', () => {
    expect(isImageFile(new File(['abc'], 'shot.png', { type: 'image/png' }))).toBe(true);
    expect(isImageFile(new File(['abc'], 'photo.webp', { type: '' }))).toBe(true);
    expect(isImageFile(new File(['abc'], 'notes.md', { type: 'text/markdown' }))).toBe(false);
    expect(formatImageBytes(512)).toBe('512 B');
    expect(formatImageBytes(2048)).toBe('2 KB');
    expect(formatImageBytes(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  it('extracts pasted clipboard images and generates unique names for generic bitmaps', () => {
    const img1 = new File(['png-1'], 'image.png', { type: 'image/png' });
    const img2 = new File(['png-2'], '', { type: 'image/png' });
    const doc = new File(['hello'], 'readme.txt', { type: 'text/plain' });

    const data = {
      items: [
        { kind: 'file', type: 'image/png', getAsFile: () => img1 },
        { kind: 'file', type: 'image/png', getAsFile: () => img2 },
        { kind: 'file', type: 'text/plain', getAsFile: () => doc },
        { kind: 'string', type: 'text/plain', getAsFile: () => null },
      ],
      files: [],
    } as unknown as DataTransfer;

    const extracted = extractClipboardFiles(data);
    expect(extracted.images).toHaveLength(2);
    expect(extracted.otherFiles).toHaveLength(1);
    expect(extracted.images[0].name).toMatch(/^pasted-image-.*\.png$/);
    expect(extracted.images[1].name).toMatch(/^pasted-image-.*-1\.png$/);
    expect(extracted.images[0].name).not.toBe(extracted.images[1].name);
  });

  it('serializes, parses, builds multimodal payloads, and strips base64 for CLI', () => {
    const tag = serializeAttachedImageTag({
      key: 'image:1',
      type: 'image',
      label: 'ui "bug".png',
      mimeType: 'image/png',
      path: '/Users/demo/.mateone/uploads/images/ui-bug.png',
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    const prompt = `<quote>\nprev text\n</quote>\n\n${tag}\n\nCheck this layout`;

    const parsed = parseUserDisplayParts(prompt);
    expect(parsed.quoteText).toBe('prev text');
    expect(parsed.images).toHaveLength(1);
    expect(parsed.images[0].name).toBe('ui "bug".png');
    expect(parsed.images[0].path).toBe('/Users/demo/.mateone/uploads/images/ui-bug.png');
    expect(parsed.images[0].dataUrl).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(parsed.bodyText).toBe('Check this layout');

    const imgOnly = parseUserDisplayParts(tag);
    expect(imgOnly.images).toHaveLength(1);
    expect(imgOnly.bodyText).toBe('');

    const mm = buildMultimodalChatContent(`${tag}\n\nDescribe it`);
    expect(Array.isArray(mm)).toBe(true);
    if (Array.isArray(mm)) {
      expect(mm[0]).toEqual({ type: 'text', text: 'Describe it' });
      expect(mm[1]).toEqual({
        type: 'image_url',
        image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' },
      });
    }

    const cliPrompt = stripImageDataUrlsForCli(`${tag}\n\nDescribe it`);
    expect(cliPrompt).not.toContain('iVBORw0KGgo=');
    expect(cliPrompt).toContain('/Users/demo/.mateone/uploads/images/ui-bug.png');

    const noImg = parseAttachedImagesFromPrompt('plain text only');
    expect(noImg.images).toHaveLength(0);
    expect(buildMultimodalChatContent('plain text only')).toBe('plain text only');
  });
});

describe('ProjectFolderDialog recent roots helpers', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
          removeItem: (k: string) => store.delete(k),
        },
      },
    });
  });

  it('adds, deduplicates, filters, and removes recent workspace roots', () => {
    addRecentWorkspaceRoot('.');
    expect(getRecentWorkspaceRoots()).toHaveLength(0);

    addRecentWorkspaceRoot('/Users/demo/alpha');
    addRecentWorkspaceRoot('/Users/demo/beta');
    addRecentWorkspaceRoot('/Users/demo/alpha');

    const list = getRecentWorkspaceRoots();
    expect(list.map((r) => r.path)).toEqual(['/Users/demo/alpha', '/Users/demo/beta']);
    expect(list[0].name).toBe('alpha');

    expect(filterWorkspaceRoots(list, 'BET')).toHaveLength(1);
    expect(filterWorkspaceRoots(list, '/alpha')).toHaveLength(1);
    expect(filterWorkspaceRoots(list, '')).toHaveLength(2);

    const afterRemove = removeRecentWorkspaceRoot('/Users/demo/alpha');
    expect(afterRemove.map((r) => r.path)).toEqual(['/Users/demo/beta']);
  });
});
