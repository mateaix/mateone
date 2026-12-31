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

  it('routes events through the multi-subscriber hub with scoped priority and over positions', () => {
    let cb: ((msg: unknown) => void) | null = null;
    const invoke = vi.fn(async () => undefined);
    vi.stubGlobal('window', {
      __TAURI_INTERNALS__: {
        transformCallback: (fn: (msg: unknown) => void) => {
          cb = fn;
          return 12;
        },
        invoke,
      },
    });

    const log: string[] = [];
    const disposeGlobal = installDesktopDragDropListener({
      priority: 'global',
      onEnter: () => {
        log.push('global:enter');
      },
      onOver: (_paths, pos) => {
        log.push(`global:over:${pos?.y ?? 'none'}`);
      },
      onLeave: () => {
        log.push('global:leave');
      },
      onDrop: (paths) => {
        log.push(`global:drop:${paths.join(',')}`);
      },
    });

    const disposeScoped = installDesktopDragDropListener({
      priority: 'scoped',
      onEnter: () => {
        log.push('scoped:enter');
      },
      onOver: (_paths, pos) => {
        log.push(`scoped:over:${pos?.y ?? 'none'}`);
      },
      onLeave: () => {
        log.push('scoped:leave');
      },
      onDrop: (paths) => {
        if (paths[0].endsWith('.zip')) return false;
        log.push(`scoped:drop:${paths.join(',')}`);
      },
    });

    // Only one native channel subscription created for both listeners.
    expect(invoke).toHaveBeenCalledTimes(1);

    cb!({ message: { kind: 'enter', paths: ['/tmp/a.md'], position: { x: 10, y: 20 } }, index: 0 });
    cb!({ message: { kind: 'over', paths: [], position: { x: 10, y: 420 } }, index: 1 });
    cb!({ message: { kind: 'drop', paths: ['/tmp/a.md'], position: { x: 10, y: 420 } }, index: 2 });
    expect(log).toEqual([
      'scoped:enter',
      'scoped:over:420',
      'scoped:drop:/tmp/a.md',
      'global:leave',
    ]);

    // Declined drop falls through to global listener.
    log.length = 0;
    cb!({ message: { kind: 'drop', paths: ['/tmp/x.zip'], position: { x: 0, y: 0 } }, index: 3 });
    expect(log).toEqual(['global:drop:/tmp/x.zip']);

    // Once scoped unmounts, global handles enter/over/drop directly.
    log.length = 0;
    disposeScoped();
    cb!({ message: { kind: 'enter', paths: ['/tmp/b.csv'] }, index: 4 });
    cb!({ message: { kind: 'drop', paths: ['/tmp/b.csv'] }, index: 5 });
    expect(log).toEqual(['global:enter', 'global:drop:/tmp/b.csv']);

    disposeGlobal();
  });
});
