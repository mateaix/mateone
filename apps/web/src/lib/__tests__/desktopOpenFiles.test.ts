import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildOpenGitStudioDetails,
  extractChannelPayload,
  installDesktopOpenFilesListener,
  isMarkdownFilePath,
  openAttachedFileInCodeReader,
  openDroppedPathsInCodeReader,
  resolveDroppedPathsFallback,
  type DesktopOpenCodeTarget,
} from '../desktopOpenFiles';
import { OPEN_GIT_STUDIO_EVENT, type OpenGitStudioDetail } from '../../features/git-studio/gitStudioApi';
import tauriConfigRaw from '../../../../desktop/src-tauri/tauri.conf.json?raw';

interface TauriFileAssociation {
  name?: string;
  description?: string;
  ext: string[];
  mimeType?: string;
  contentTypes?: string[];
  role?: string;
  rank?: string;
}

describe('desktopOpenFiles', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('groups multiple opened files from the same repo into one OpenGitStudioDetail', () => {
    const targets: DesktopOpenCodeTarget[] = [
      { rootPath: '/repo/mateone', filePath: 'src/main.rs', tab: 'reader', isGitRepo: true },
      { rootPath: '/repo/mateone', filePath: 'README.md', tab: 'reader', isGitRepo: true },
      { rootPath: '/repo/mateone', filePath: 'apps/web/index.ts', tab: 'reader', isGitRepo: true },
    ];
    const details = buildOpenGitStudioDetails(targets, 100);
    expect(details).toHaveLength(1);
    expect(details[0]).toEqual({
      rootPath: '/repo/mateone',
      tab: 'reader',
      path: 'src/main.rs',
      paths: ['src/main.rs', 'README.md', 'apps/web/index.ts'],
      openNonce: 100,
    });
  });

  it('unwraps Tauri v2 Channel envelopes and detects markdown paths', () => {
    expect(isMarkdownFilePath('docs/README.md')).toBe(true);
    expect(isMarkdownFilePath('note.MARKDOWN')).toBe(true);
    expect(isMarkdownFilePath('guide.mdx')).toBe(true);
    expect(isMarkdownFilePath('src/main.rs')).toBe(false);

    const wrapped = { message: [{ rootPath: '/r', filePath: 'a.md' }], index: 3 };
    expect(extractChannelPayload<DesktopOpenCodeTarget[]>(wrapped)).toEqual([
      { rootPath: '/r', filePath: 'a.md' },
    ]);
    expect(extractChannelPayload<DesktopOpenCodeTarget[]>([{ rootPath: '/r', filePath: 'b.rs' }])).toEqual([
      { rootPath: '/r', filePath: 'b.rs' },
    ]);
  });

  it('handles folders and standalone markdown files outside git repos', () => {
    const targets: DesktopOpenCodeTarget[] = [
      { rootPath: '/Users/dev/project', filePath: null, tab: 'reader', isGitRepo: true },
      { rootPath: '/Users/dev/notes', filePath: 'draft.md', tab: 'reader', isGitRepo: false },
    ];
    const details = buildOpenGitStudioDetails(targets, 50);
    expect(details).toEqual([
      { rootPath: '/Users/dev/project', tab: 'reader', openNonce: 50 },
      {
        rootPath: '/Users/dev/notes',
        tab: 'reader',
        path: 'draft.md',
        paths: ['draft.md'],
        previewMode: true,
        previewMarkdown: true,
        openNonce: 51,
      },
    ]);
  });

  it('sets previewMode across multi-format files and filters unsupported binaries on drop', async () => {
    const details = buildOpenGitStudioDetails(
      [
        { rootPath: '/dir', filePath: 'page.html', tab: 'reader' },
        { rootPath: '/dir', filePath: 'chart.svg', tab: 'reader' },
        { rootPath: '/dir', filePath: 'data.json', tab: 'reader' },
        { rootPath: '/dir', filePath: 'table.csv', tab: 'reader' },
        { rootPath: '/dir', filePath: 'doc.pdf', tab: 'reader' },
        { rootPath: '/dir', filePath: 'pic.png', tab: 'reader' },
      ],
      200,
    );
    expect(details).toHaveLength(1);
    expect(details[0].previewMode).toBe(true);
    expect(details[0].paths).toEqual(['page.html', 'chart.svg', 'data.json', 'table.csv', 'doc.pdf', 'pic.png']);

    expect(resolveDroppedPathsFallback(['/Users/dev/docs/report.csv'])).toEqual([
      { rootPath: '/Users/dev/docs', filePath: 'report.csv', tab: 'reader' },
    ]);

    const dispatched: OpenGitStudioDetail[] = [];
    const fakeStorage = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => fakeStorage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          fakeStorage.set(k, v);
        },
        removeItem: (k: string) => {
          fakeStorage.delete(k);
        },
      },
      dispatchEvent: (ev: Event) => {
        if (ev.type === OPEN_GIT_STUDIO_EVENT) {
          dispatched.push((ev as CustomEvent<OpenGitStudioDetail>).detail);
        }
        return true;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true } as Response)),
    );

    const res = await openDroppedPathsInCodeReader([
      '/Users/dev/docs/notes.md',
      '/Users/dev/docs/archive.zip',
    ]);
    expect(res).toEqual({ opened: 1, skipped: ['archive.zip'] });
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].previewMode).toBe(true);
    expect(dispatched[0].path).toBe('notes.md');
  });

  it('handles both cold-start invoke return and warm-start channel callback', async () => {
    const dispatched: OpenGitStudioDetail[] = [];
    let registeredCb: ((msg: unknown) => void) | null = null;

    const fakeStorage = new Map<string, string>();
    const fakeWindow = {
      location: { search: '' },
      localStorage: {
        getItem: (k: string) => fakeStorage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          fakeStorage.set(k, v);
        },
        removeItem: (k: string) => {
          fakeStorage.delete(k);
        },
      },
      dispatchEvent: (ev: Event) => {
        if (ev.type === OPEN_GIT_STUDIO_EVENT) {
          dispatched.push((ev as CustomEvent<OpenGitStudioDetail>).detail);
        }
        return true;
      },
      __TAURI_INTERNALS__: {
        transformCallback: (cb: (msg: unknown) => void) => {
          registeredCb = cb;
          return 42;
        },
        invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
          expect(cmd).toBe('subscribe_open_code_files');
          expect(args?.onEvent).toBe('__CHANNEL__:42');
          return [
            { rootPath: '/repo/a', filePath: 'README.md', tab: 'reader', isGitRepo: true },
          ] as DesktopOpenCodeTarget[];
        }),
      },
    };

    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true } as Response)),
    );

    const dispose = installDesktopOpenFilesListener();
    await new Promise((r) => setTimeout(r, 20));

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].rootPath).toBe('/repo/a');
    expect(dispatched[0].tab).toBe('reader');
    expect(dispatched[0].path).toBe('README.md');

    expect(registeredCb).not.toBeNull();
    registeredCb!({
      message: [
        { rootPath: '/repo/b', filePath: 'docs/guide.md', tab: 'reader', isGitRepo: true },
        { rootPath: '/repo/b', filePath: 'src/lib.rs', tab: 'reader', isGitRepo: true },
      ],
      index: 0,
    });
    await new Promise((r) => setTimeout(r, 20));

    expect(dispatched).toHaveLength(2);
    expect(dispatched[1].rootPath).toBe('/repo/b');
    expect(dispatched[1].paths).toEqual(['docs/guide.md', 'src/lib.rs']);
    expect(dispatched[1].previewMarkdown).toBe(true);
    expect(dispatched[1].openNonce).toBeGreaterThan(dispatched[0].openNonce!);

    dispose();
  });

  it('declares comprehensive code, markdown, and folder fileAssociations in tauri.conf.json', () => {
    const parsed = JSON.parse(tauriConfigRaw) as {
      bundle?: { fileAssociations?: TauriFileAssociation[] };
    };
    const associations = parsed.bundle?.fileAssociations ?? [];
    expect(associations.length).toBeGreaterThanOrEqual(10);

    const allExts = new Set<string>();
    const allContentTypes = new Set<string>();
    for (const assoc of associations) {
      expect(assoc.ext.length).toBeGreaterThan(0);
      expect(assoc.role).toBe('Editor');
      expect(assoc.rank).toBe('Alternate');
      for (const ext of assoc.ext) allExts.add(ext);
      for (const ct of assoc.contentTypes ?? []) allContentTypes.add(ct);
    }

    for (const ext of [
      'md',
      'markdown',
      'mdx',
      'rs',
      'ts',
      'tsx',
      'py',
      'go',
      'java',
      'c',
      'cpp',
      'json',
      'yaml',
      'toml',
      'sql',
      'sh',
    ]) {
      expect(allExts.has(ext)).toBe(true);
    }

    for (const uti of ['public.folder', 'public.source-code', 'net.daringfireball.markdown']) {
      expect(allContentTypes.has(uti)).toBe(true);
    }
  });

  it('opens chat-attached files from disk path, virtual content, and binary disk path', async () => {
    const dispatched: OpenGitStudioDetail[] = [];
    const fakeStorage = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => fakeStorage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          fakeStorage.set(k, v);
        },
        removeItem: (k: string) => {
          fakeStorage.delete(k);
        },
      },
      dispatchEvent: (ev: Event) => {
        if (ev.type === OPEN_GIT_STUDIO_EVENT) {
          dispatched.push((ev as CustomEvent<OpenGitStudioDetail>).detail);
        }
        return true;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true } as Response)),
    );

    // 1. Absolute disk path (.md) with embedded fallback content
    const okDisk = await openAttachedFileInCodeReader({
      name: '对抗性-Review-结论.md',
      path: '/Users/mate/Desktop/对抗性-Review-结论.md',
      content: '# 结论\n\n细节内容',
    });
    expect(okDisk).toBe(true);
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]).toMatchObject({
      rootPath: '/Users/mate/Desktop',
      tab: 'reader',
      path: '对抗性-Review-结论.md',
      previewMode: true,
      previewMarkdown: true,
      snippet: {
        code: '# 结论\n\n细节内容',
        suggestedPath: '对抗性-Review-结论.md',
      },
    });

    // 2. Virtual-only content (no path)
    const okVirtual = await openAttachedFileInCodeReader({
      name: 'notes.md',
      content: '# Hello virtual',
    });
    expect(okVirtual).toBe(true);
    expect(dispatched).toHaveLength(2);
    expect(dispatched[1]).toMatchObject({
      rootPath: '.',
      tab: 'reader',
      path: null,
      previewMode: true,
      previewMarkdown: true,
      snippet: {
        code: '# Hello virtual',
        suggestedPath: 'notes.md',
      },
    });

    // 3. Binary disk path (.pdf) does NOT attach placeholder content as fallback snippet
    const okPdf = await openAttachedFileInCodeReader({
      name: 'report.pdf',
      path: '/Users/mate/Docs/report.pdf',
      content: '[Binary attachment: report.pdf (120 KB)]',
    });
    expect(okPdf).toBe(true);
    expect(dispatched).toHaveLength(3);
    expect(dispatched[2]).toMatchObject({
      rootPath: '/Users/mate/Docs',
      tab: 'reader',
      path: 'report.pdf',
      previewMode: true,
    });
    expect(dispatched[2].snippet).toBeUndefined();
  });

  it('retains cold-launch targets across StrictMode unmount/remount while health check is pending', async () => {
    const dispatched: OpenGitStudioDetail[] = [];
    let resolveHealth!: (res: Response) => void;
    let subscribeCalls = 0;

    const fakeStorage = new Map<string, string>();
    vi.stubGlobal('window', {
      location: { search: '' },
      localStorage: {
        getItem: (k: string) => fakeStorage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          fakeStorage.set(k, v);
        },
        removeItem: (k: string) => {
          fakeStorage.delete(k);
        },
      },
      dispatchEvent: (ev: Event) => {
        if (ev.type === OPEN_GIT_STUDIO_EVENT) {
          dispatched.push((ev as CustomEvent<OpenGitStudioDetail>).detail);
        }
        return true;
      },
      __TAURI_INTERNALS__: {
        transformCallback: () => 99,
        invoke: vi.fn(async () => {
          subscribeCalls += 1;
          if (subscribeCalls === 1) {
            return [{ rootPath: '/repo/cold', filePath: 'README.md', tab: 'reader' }];
          }
          return [];
        }),
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveHealth = resolve;
          }),
      ),
    );

    const dispose1 = installDesktopOpenFilesListener();
    await new Promise((r) => setTimeout(r, 10));
    dispose1();
    resolveHealth({ ok: true } as Response);
    await new Promise((r) => setTimeout(r, 15));
    expect(dispatched).toHaveLength(0);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true } as Response)),
    );
    const dispose2 = installDesktopOpenFilesListener();
    await new Promise((r) => setTimeout(r, 25));
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].rootPath).toBe('/repo/cold');
    expect(dispatched[0].path).toBe('README.md');
    dispose2();
  });
});
