import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listLocalDirectories } from '../lib/localRuntime';
import {
  buildMultimodalChatContent,
  extractClipboardFiles,
  formatImageBytes,
  isImageFile,
  parseAttachedImagesFromPrompt,
  planUploadImageResize,
  serializeAttachedImageTag,
  stripImageDataUrlsForCli,
} from '../features/workspace/composerImages';
import {
  resolveUserImageTileGeometry,
  userImageTileHeight,
} from '../features/workspace/UserMessageImageStrip';
import { isConversationalSetupPrompt } from '../lib/setupConcierge';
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

describe('multimodal setup guard, image resizing, and adaptive strip geometry', () => {
  it('never hijacks prompts with attached image tags even when base64 contains setup keywords', () => {
    const prompt =
      '<attached-image name="pasted-image.png" mime="image/png" data-url="data:image/png;base64,AAAAaddBBBnvidiaCCCnimDDD">[attached image: pasted-image.png]</attached-image>\n\n这张图有啥';
    expect(isConversationalSetupPrompt(prompt)).toBe(false);
    expect(isConversationalSetupPrompt('帮我接入 NVIDIA NIM')).toBe(true);
    expect(
      isConversationalSetupPrompt(
        '请在同一项目中继续迭代升级：\n1）新增 POST /api/sources/probe；\n2）新增每日早报推送配置以及定时采集命令（node src/cli.mjs collect）',
      ),
    ).toBe(false);
    expect(isConversationalSetupPrompt('开发一个每天定时采集新闻的网页应用')).toBe(false);
    expect(isConversationalSetupPrompt('每天早上9点帮我巡检项目状态')).toBe(true);
  });

  it('plans upload image resizes cleanly without over-shrinking legible screenshots', () => {
    expect(planUploadImageResize(800, 600)).toBeNull();
    expect(planUploadImageResize(0, 100)).toBeNull();

    const retina = planUploadImageResize(3200, 1800);
    expect(retina).toEqual({ width: 1600, height: 900, longEdge: 1600 });

    const tall = planUploadImageResize(1000, 4000);
    expect(tall).not.toBeNull();
    expect(tall!.width).toBeLessThan(1000);
    expect(tall!.height).toBeLessThan(4000);
    expect(tall!.width * tall!.height).toBeLessThanOrEqual(4_000_000);
  });

  it('computes aspect-aware user message image tile geometry', () => {
    expect(userImageTileHeight(1)).toBe(176);
    expect(userImageTileHeight(2)).toBe(132);
    expect(userImageTileHeight(4)).toBe(104);

    const wide = resolveUserImageTileGeometry({ width: 1600, height: 900 }, 176);
    expect(wide.width).toBeGreaterThan(wide.height);
    expect(wide.fit).toBe('cover');

    const tall = resolveUserImageTileGeometry({ width: 400, height: 1600 }, 176);
    expect(tall.anchor).toBe('top');
    expect(tall.width).toBe(Math.round(0.7 * 176));

    const tiny = resolveUserImageTileGeometry({ width: 32, height: 32 }, 176);
    expect(tiny.fit).toBe('natural');
  });
});

describe('listLocalDirectories same-origin & error formatting', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        location: { origin: 'http://127.0.0.1:5173' },
        localStorage: {
          getItem: () => null,
          setItem: () => {},
          removeItem: () => {},
        },
      },
    });
  });

  it('prefers same-origin /__mateone/list-dirs in dev without calling :8082', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        current_path: '/Users/demo/repo',
        parent_path: '/Users/demo',
        quick_roots: [],
        entries: [{ name: 'apps', path: '/Users/demo/repo/apps', is_git_repo: false }],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await listLocalDirectories('.');
    expect(res.current_path).toBe('/Users/demo/repo');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/__mateone/list-dirs');
  });

  it('does not duplicate the runtime URL when formatting offline errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(listLocalDirectories('.')).rejects.toThrow(
      'http://127.0.0.1:8082 · Failed to fetch',
    );
  });
});
