import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatAttachmentSize,
  installDesktopDragDropListener,
  isLikelyBinaryFileName,
  readDroppedLocalFiles,
  type DroppedLocalFilePayload,
} from '../desktopDragDrop';

describe('desktopDragDrop', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('classifies binary extensions and formats attachment sizes', () => {
    expect(isLikelyBinaryFileName('report.pdf')).toBe(true);
    expect(isLikelyBinaryFileName('deck.PPTX')).toBe(true);
    expect(isLikelyBinaryFileName('data.sqlite')).toBe(true);
    expect(isLikelyBinaryFileName('notes.md')).toBe(false);
    expect(isLikelyBinaryFileName('main.rs')).toBe(false);
    expect(formatAttachmentSize(512)).toBe('512 B');
    expect(formatAttachmentSize(2048)).toBe('2.0 KB');
    expect(formatAttachmentSize(2 * 1024 * 1024)).toBe('2.00 MB');
  });

  it('unwraps Tauri v2 Channel envelopes for enter, leave, and drop', async () => {
    let cb: ((msg: unknown) => void) | null = null;
    const events: string[] = [];
    let droppedPaths: string[] = [];

    const fakePayload: DroppedLocalFilePayload[] = [
      {
        kind: 'text',
        path: '/tmp/hello.md',
        name: 'hello.md',
        mimeType: 'text/plain',
        sizeBytes: 12,
        lineCount: 1,
        content: '# Hello MateOne',
        truncated: false,
      },
    ];

    vi.stubGlobal('window', {
      __TAURI_INTERNALS__: {
        transformCallback: (fn: (msg: unknown) => void) => {
          cb = fn;
          return 7;
        },
        invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
          if (cmd === 'subscribe_desktop_drag_drop') {
            expect(args?.onEvent).toBe('__CHANNEL__:7');
            return undefined;
          }
          if (cmd === 'read_dropped_local_files') {
            expect(args?.paths).toEqual(['/tmp/hello.md']);
            return fakePayload;
          }
          return undefined;
        }),
      },
    });

    const dispose = installDesktopDragDropListener({
      onEnter: () => events.push('enter'),
      onLeave: () => events.push('leave'),
      onDrop: (paths) => {
        events.push('drop');
        droppedPaths = paths;
      },
    });

    expect(cb).not.toBeNull();
    cb!({ message: { kind: 'enter', paths: ['/tmp/hello.md'] }, index: 0 });
    cb!({ message: { kind: 'leave', paths: [] }, index: 1 });
    cb!({ message: { kind: 'drop', paths: ['/tmp/hello.md'] }, index: 2 });

    expect(events).toEqual(['enter', 'leave', 'drop']);
    expect(droppedPaths).toEqual(['/tmp/hello.md']);

    const read = await readDroppedLocalFiles(['/tmp/hello.md']);
    expect(read).toEqual(fakePayload);

    dispose();
  });
});
