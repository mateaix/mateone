import {
  createLocalDirectory,
  listLocalDirectories,
  pickDesktopWorkspaceDirectory,
  statLocalPath,
  type DirectoryBrowserListing,
  type DirectoryCreateResult,
  type PathStatResult,
} from '../../lib/localRuntime';
import { isTauriDesktop } from '../../lib/connection';

export interface DirectoryBrowseAdapter {
  id: string;
  label: string;
  kind: 'local' | 'remote';
  listDir: (path?: string, showHidden?: boolean) => Promise<DirectoryBrowserListing>;
  createDir?: (parentPath: string, name: string) => Promise<DirectoryCreateResult>;
  statPath?: (path: string) => Promise<PathStatResult>;
  pickNative?: (initialDir?: string) => Promise<string | null>;
}

/**
 * Creates the default local directory adapter combining Tauri native dialogs,
 * Vite dev same-origin middleware, and the Rust agent-runtime HTTP API.
 */
export function createLocalDirectoryAdapter(): DirectoryBrowseAdapter {
  const desktop = isTauriDesktop();
  return {
    id: 'local',
    label: 'Local',
    kind: 'local',
    listDir: (path, showHidden) => listLocalDirectories(path, showHidden),
    createDir: (parentPath, name) => createLocalDirectory(parentPath, name),
    statPath: (path) => statLocalPath(path),
    pickNative: desktop ? (initialDir) => pickDesktopWorkspaceDirectory(initialDir) : undefined,
  };
}

export const PURE_CHAT_MODE_KEY = 'mateone.workspace.pureChat';

/** Returns true when the workspace represents pure-chat mode (no bound project folder). */
export function isPureChatRoot(path: string): boolean {
  const trimmed = path.trim();
  return !trimmed || trimmed === '.';
}

function getSafeModeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as { localStorage?: Storage }).localStorage ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

/** Returns true when the user explicitly opted into pure-chat mode (disables auto cwd resolution). */
export function isExplicitPureChatMode(): boolean {
  const storage = getSafeModeStorage();
  if (!storage) return false;
  try {
    return storage.getItem(PURE_CHAT_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setExplicitPureChatMode(enabled: boolean): void {
  const storage = getSafeModeStorage();
  if (!storage) return;
  try {
    if (enabled) {
      storage.setItem(PURE_CHAT_MODE_KEY, '1');
    } else {
      storage.removeItem(PURE_CHAT_MODE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Formats a concise parent-directory hint for list rows, e.g.
 * `/Users/alex/Codes/mate/mateone` -> `~/Codes/mate`
 * `/opt/services/data/apps/web` -> `…/data/apps`
 */
export function compactParentHint(fullPath: string): string {
  const trimmed = fullPath.trim();
  if (!trimmed || trimmed === '.') return '';

  const isWin = /^[A-Za-z]:[\\/]/.test(trimmed) || (trimmed.includes('\\') && !trimmed.includes('/'));
  const sep = isWin ? '\\' : '/';
  const cleaned = trimmed.replace(/[\\/]+$/, '');
  if (!cleaned) return '';

  if (!isWin) {
    if (cleaned === '/') return '';
    const lastIdx = cleaned.lastIndexOf('/');
    if (lastIdx <= 0) return lastIdx === 0 ? '/' : '';
    const parent = cleaned.slice(0, lastIdx);
    const homeShort = parent
      .replace(/^\/Users\/[^/]+(?=\/|$)/, '~')
      .replace(/^\/home\/[^/]+(?=\/|$)/, '~');
    if (homeShort === '~') return '~';
    const segs = homeShort.split('/').filter(Boolean);
    if (homeShort.startsWith('~/')) {
      if (segs.length <= 3) return homeShort;
      return `…/${segs.slice(-2).join('/')}`;
    }
    if (segs.length <= 2) return `/${segs.join('/')}`;
    return `…/${segs.slice(-2).join('/')}`;
  }

  // Windows path handling
  const lastIdx = cleaned.lastIndexOf('\\');
  if (lastIdx < 0) return '';
  if (lastIdx === 2 && /^[A-Za-z]:\\/.test(cleaned)) {
    return `${cleaned.slice(0, 2)}\\`;
  }
  const parent = cleaned.slice(0, lastIdx);
  const segs = parent.split('\\').filter(Boolean);
  if (segs.length <= 3) return segs.join(sep);
  return `…\\${segs.slice(-2).join(sep)}`;
}
