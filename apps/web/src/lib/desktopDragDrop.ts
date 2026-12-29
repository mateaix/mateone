import { extractChannelPayload } from './desktopOpenFiles';

export interface DesktopDragDropEvent {
  kind: 'enter' | 'leave' | 'drop';
  paths: string[];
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

export function installDesktopDragDropListener(handlers: {
  onEnter?: (paths: string[]) => void;
  onLeave?: () => void;
  onDrop: (paths: string[]) => void;
}): () => void {
  const tauri = getTauriInternals();
  if (!tauri) return () => {};

  let disposed = false;

  const cbId = tauri.transformCallback((msg) => {
    if (disposed) return;
    const payload = extractChannelPayload<DesktopDragDropEvent>(msg);
    if (!payload || typeof payload !== 'object' || !('kind' in payload)) return;
    if (payload.kind === 'enter') {
      handlers.onEnter?.(Array.isArray(payload.paths) ? payload.paths : []);
    } else if (payload.kind === 'leave') {
      handlers.onLeave?.();
    } else if (payload.kind === 'drop' && Array.isArray(payload.paths) && payload.paths.length > 0) {
      handlers.onDrop(payload.paths);
    }
  });

  void tauri
    .invoke('subscribe_desktop_drag_drop', {
      onEvent: `__CHANNEL__:${cbId}`,
    })
    .catch(() => {
      // Running against an older desktop shell without this command is safe to ignore.
    });

  return () => {
    disposed = true;
  };
}
