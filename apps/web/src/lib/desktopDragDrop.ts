import { extractChannelPayload } from './desktopOpenFiles';

export interface DragDropPosition {
  x: number;
  y: number;
}

export interface DesktopDragDropEvent {
  kind: 'enter' | 'over' | 'leave' | 'drop';
  paths: string[];
  position?: DragDropPosition;
}

export interface DroppedLocalFilePayload {
  kind: 'image' | 'text' | 'binary' | 'directory' | 'image-too-large' | 'unreadable';
  path: string;
  name: string;
  mimeType?: string | null;
  sizeBytes: number;
  lineCount?: number | null;
  content?: string | null;
  dataUrl?: string | null;
  truncated: boolean;
}

interface TauriDragDropInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  transformCallback: (cb: (msg: unknown) => void, once?: boolean) => number;
}

function getTauriInternals(): TauriDragDropInternals | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { __TAURI_INTERNALS__?: Partial<TauriDragDropInternals> };
  const t = w.__TAURI_INTERNALS__;
  if (typeof t?.invoke === 'function' && typeof t?.transformCallback === 'function') {
    return t as TauriDragDropInternals;
  }
  return null;
}

const KNOWN_BINARY_EXTS = new Set([
  'pdf',
  'pptx',
  'ppt',
  'docx',
  'doc',
  'xlsx',
  'xls',
  'zip',
  'tar',
  'gz',
  'bz2',
  'xz',
  '7z',
  'rar',
  'dmg',
  'exe',
  'msi',
  'deb',
  'rpm',
  'sqlite',
  'sqlite3',
  'db',
  'mp4',
  'mov',
  'mkv',
  'avi',
  'webm',
  'mp3',
  'wav',
  'flac',
  'm4a',
  'wasm',
  'o',
  'a',
  'so',
  'dylib',
  'dll',
  'bin',
  'class',
  'pyc',
  'ico',
  'icns',
  'bmp',
  'tiff',
]);

export function isLikelyBinaryFileName(name: string): boolean {
  const dot = name.lastIndexOf('.');
  if (dot < 0 || dot === name.length - 1) return false;
  return KNOWN_BINARY_EXTS.has(name.slice(dot + 1).toLowerCase());
}

export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function readDroppedLocalFiles(paths: string[]): Promise<DroppedLocalFilePayload[]> {
  const tauri = getTauriInternals();
  if (!tauri || !Array.isArray(paths) || paths.length === 0) return [];
  try {
    const res = await tauri.invoke<DroppedLocalFilePayload[]>('read_dropped_local_files', {
      paths,
    });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

export interface DesktopDragDropHandlers {
  priority?: 'scoped' | 'global';
  onEnter?: (paths: string[], position?: DragDropPosition) => void;
  onOver?: (paths: string[], position?: DragDropPosition) => void;
  onLeave?: () => void;
  onDrop: (paths: string[], position?: DragDropPosition) => boolean | void;
}

interface HubSubscriber {
  id: number;
  priority: 'scoped' | 'global';
  handlers: DesktopDragDropHandlers;
}

let nextSubId = 1;
let hubSubscribers: HubSubscriber[] = [];
let hubBoundTauri: TauriDragDropInternals | null = null;
let lastActivePaths: string[] = [];

function dispatchHubEvent(payload: DesktopDragDropEvent): void {
  const scoped = hubSubscribers.filter((s) => s.priority === 'scoped');
  const globals = hubSubscribers.filter((s) => s.priority === 'global');

  if (payload.kind === 'enter') {
    const paths = Array.isArray(payload.paths) ? payload.paths : [];
    lastActivePaths = paths;
    if (scoped.length > 0) {
      scoped[scoped.length - 1].handlers.onEnter?.(paths, payload.position);
    } else {
      for (const g of globals) g.handlers.onEnter?.(paths, payload.position);
    }
    return;
  }

  if (payload.kind === 'over') {
    const paths = Array.isArray(payload.paths) && payload.paths.length > 0 ? payload.paths : lastActivePaths;
    if (scoped.length > 0) {
      scoped[scoped.length - 1].handlers.onOver?.(paths, payload.position);
    } else {
      for (const g of globals) g.handlers.onOver?.(paths, payload.position);
    }
    return;
  }

  if (payload.kind === 'leave') {
    lastActivePaths = [];
    for (const s of scoped) s.handlers.onLeave?.();
    for (const g of globals) g.handlers.onLeave?.();
    return;
  }

  if (payload.kind === 'drop' && Array.isArray(payload.paths) && payload.paths.length > 0) {
    lastActivePaths = [];
    if (scoped.length > 0) {
      const top = scoped[scoped.length - 1];
      const result = top.handlers.onDrop(payload.paths, payload.position);
      if (result !== false) {
        for (const g of globals) g.handlers.onLeave?.();
        return;
      }
    }
    for (const g of globals) {
      g.handlers.onDrop(payload.paths, payload.position);
    }
  }
}

function ensureHubChannel(tauri: TauriDragDropInternals): void {
  if (hubBoundTauri === tauri) return;
  hubBoundTauri = tauri;

  const cbId = tauri.transformCallback((msg) => {
    if (hubBoundTauri !== tauri || hubSubscribers.length === 0) return;
    const payload = extractChannelPayload<DesktopDragDropEvent>(msg);
    if (!payload || typeof payload !== 'object' || !('kind' in payload)) return;
    dispatchHubEvent(payload);
  });

  void tauri
    .invoke('subscribe_desktop_drag_drop', {
      onEvent: `__CHANNEL__:${cbId}`,
    })
    .catch(() => {
      // Running against an older desktop shell without this command is safe to ignore.
    });
}

export function installDesktopDragDropListener(handlers: DesktopDragDropHandlers): () => void {
  const tauri = getTauriInternals();
  if (!tauri) return () => {};

  ensureHubChannel(tauri);
  const sub: HubSubscriber = {
    id: nextSubId++,
    priority: handlers.priority ?? 'scoped',
    handlers,
  };
  hubSubscribers.push(sub);

  return () => {
    hubSubscribers = hubSubscribers.filter((item) => item.id !== sub.id);
    if (hubSubscribers.length === 0) {
      hubBoundTauri = null;
      lastActivePaths = [];
    }
  };
}
