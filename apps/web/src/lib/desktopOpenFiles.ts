import { getConnectionConfig } from './connection';
import { addRecentWorkspaceRoot } from '../features/workspace/ProjectFolderDialog';
import { openGitStudio, type OpenGitStudioDetail } from '../features/git-studio/gitStudioApi';

export interface DesktopOpenCodeTarget {
  rootPath: string;
  filePath?: string | null;
  tab?: 'commit' | 'log' | 'reader' | 'pr';
  isGitRepo?: boolean;
}

interface TauriOpenFilesInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  transformCallback: (cb: (msg: unknown) => void, once?: boolean) => number;
}

function getTauriInternals(): TauriOpenFilesInternals | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { __TAURI_INTERNALS__?: Partial<TauriOpenFilesInternals> };
  const t = w.__TAURI_INTERNALS__;
  if (typeof t?.invoke === 'function' && typeof t?.transformCallback === 'function') {
    return t as TauriOpenFilesInternals;
  }
  return null;
}

/**
 * Unwraps a Tauri v2 `Channel<T>` callback envelope (`{ message: T, index?: number }`)
 * while staying compatible with bare payloads in unit tests or older wrappers.
 */
export function extractChannelPayload<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object' && !Array.isArray(raw) && 'message' in (raw as Record<string, unknown>)) {
    const inner = (raw as { message?: unknown }).message;
    return inner === undefined || inner === null ? null : (inner as T);
  }
  return raw as T;
}

export function isMarkdownFilePath(path?: string | null): boolean {
  if (!path) return false;
  const lower = path.toLowerCase();
  return (
    lower.endsWith('.md') ||
    lower.endsWith('.markdown') ||
    lower.endsWith('.mdx') ||
    lower.endsWith('.mdown') ||
    lower.endsWith('.mkd')
  );
}

/**
 * Groups opened targets by `rootPath` so opening multiple files from the same
 * repository creates one `OpenGitStudioDetail` containing all tabs in `paths`.
 */
export function buildOpenGitStudioDetails(
  targets: DesktopOpenCodeTarget[],
  baseNonce = Date.now(),
): OpenGitStudioDetail[] {
  const details: OpenGitStudioDetail[] = [];
  const fileGroupIdx = new Map<string, number>();
  let nonce = baseNonce;

  for (const target of targets) {
    const rootPath = target.rootPath?.trim();
    if (!rootPath) continue;
    const filePath = target.filePath?.trim() || null;

    if (!filePath) {
      details.push({
        rootPath,
        tab: target.tab ?? 'reader',
        openNonce: nonce++,
      });
      continue;
    }

    const existingIdx = fileGroupIdx.get(rootPath);
    if (existingIdx !== undefined) {
      const existing = details[existingIdx];
      const nextPaths = existing.paths ? [...existing.paths] : existing.path ? [existing.path] : [];
      if (!nextPaths.includes(filePath)) {
        nextPaths.push(filePath);
      }
      existing.paths = nextPaths;
      if (!existing.path) existing.path = filePath;
      if (isMarkdownFilePath(existing.path)) {
        existing.previewMarkdown = true;
      }
      continue;
    }

    fileGroupIdx.set(rootPath, details.length);
    const detail: OpenGitStudioDetail = {
      rootPath,
      tab: target.tab ?? 'reader',
      path: filePath,
      paths: [filePath],
      openNonce: nonce++,
    };
    if (isMarkdownFilePath(filePath)) {
      detail.previewMarkdown = true;
    }
    details.push(detail);
  }

  return details;
}

/**
 * Waits briefly for the local runtime HTTP server (`/health`) to become ready
 * during desktop cold launch so the first code-reader request does not race startup.
 */
export async function waitForLocalRuntimeReady(timeoutMs = 5000): Promise<boolean> {
  if (typeof fetch !== 'function') return true;
  const baseUrl = getConnectionConfig().localRuntimeUrl.replace(/\/+$/, '');
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const ctrl = new AbortController();
    const timer = globalThis.setTimeout(() => ctrl.abort(), 500);
    try {
      const res = await fetch(`${baseUrl}/health`, { signal: ctrl.signal });
      if (res.ok) return true;
    } catch {
      // Retry until timeout expires.
    } finally {
      globalThis.clearTimeout(timer);
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise<void>((resolve) => {
      globalThis.setTimeout(resolve, Math.min(150, remaining));
    });
  }
  return false;
}

let openFilesNonceCounter = 1;

/**
 * Subscribes to OS-level file/folder open requests (Finder/Explorer "Open With",
 * Dock drops, CLI args, and single-instance forwarding) and routes them directly
 * into MateOne's Code & Git reader view.
 */
export function installDesktopOpenFilesListener(): () => void {
  const tauri = getTauriInternals();
  if (!tauri) return () => {};

  let disposed = false;

  const dispatchTargets = async (targets: DesktopOpenCodeTarget[]) => {
    if (disposed || !Array.isArray(targets) || targets.length === 0) return;
    const baseNonce = Date.now() * 100 + openFilesNonceCounter;
    openFilesNonceCounter += targets.length;
    const details = buildOpenGitStudioDetails(targets, baseNonce);
    if (details.length === 0) return;

    await waitForLocalRuntimeReady(5000);
    if (disposed) return;

    for (const detail of details) {
      addRecentWorkspaceRoot(detail.rootPath);
      openGitStudio(detail);
    }
  };

  const cbId = tauri.transformCallback((msg) => {
    const payload = extractChannelPayload<DesktopOpenCodeTarget[]>(msg);
    if (Array.isArray(payload)) {
      void dispatchTargets(payload);
    }
  });

  void tauri
    .invoke<DesktopOpenCodeTarget[]>('subscribe_open_code_files', {
      onEvent: `__CHANNEL__:${cbId}`,
    })
    .then((initial) => {
      if (Array.isArray(initial) && initial.length > 0) {
        void dispatchTargets(initial);
      }
    })
    .catch(() => {
      // Running against an older shell build without this command is safe to ignore.
    });

  return () => {
    disposed = true;
  };
}
