import { getConnectionConfig } from './connection';
import { addRecentWorkspaceRoot } from '../features/workspace/ProjectFolderDialog';
import {
  getReaderPreviewKind,
  isBinaryReaderPreviewKind,
  isParseableForCodeReader,
} from '../features/git-studio/codeReaderPreview';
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
      if (getReaderPreviewKind(existing.path) !== null) {
        existing.previewMode = true;
      }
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
    if (getReaderPreviewKind(filePath) !== null) {
      detail.previewMode = true;
    }
    if (isMarkdownFilePath(filePath)) {
      detail.previewMarkdown = true;
    }
    details.push(detail);
  }

  return details;
}

/**
 * Pure-JS fallback path splitter used when the native Tauri
 * `resolve_open_code_targets_cmd` command is unavailable.
 */
export function resolveDroppedPathsFallback(paths: string[]): DesktopOpenCodeTarget[] {
  const targets: DesktopOpenCodeTarget[] = [];
  for (const raw of paths) {
    const clean = raw?.trim();
    if (!clean) continue;
    const normalized = clean.replace(/\\/g, '/').replace(/\/+$/, '');
    const slashIdx = normalized.lastIndexOf('/');
    if (slashIdx < 0) {
      targets.push({ rootPath: '.', filePath: normalized, tab: 'reader' });
      continue;
    }
    const parent = slashIdx === 0 ? '/' : normalized.slice(0, slashIdx);
    const name = normalized.slice(slashIdx + 1);
    targets.push({
      rootPath: parent,
      filePath: name || null,
      tab: 'reader',
    });
  }
  return targets;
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

function nextOpenNonce(step = 1): number {
  const nonce = Date.now() * 100 + openFilesNonceCounter;
  openFilesNonceCounter += step;
  return nonce;
}

/**
 * Resolves native dropped filesystem paths, filters out unparseable binaries,
 * and opens all supported files/folders in Code & Git Studio preview mode.
 */
export async function openDroppedPathsInCodeReader(
  paths: string[],
): Promise<{ opened: number; skipped: string[] }> {
  const cleanPaths = (paths ?? []).map((p) => p?.trim()).filter((p): p is string => Boolean(p));
  if (cleanPaths.length === 0) return { opened: 0, skipped: [] };

  let targets: DesktopOpenCodeTarget[] = [];
  const tauri = getTauriInternals();
  if (tauri) {
    try {
      const res = await tauri.invoke<DesktopOpenCodeTarget[]>('resolve_open_code_targets_cmd', {
        paths: cleanPaths,
      });
      if (Array.isArray(res) && res.length > 0) {
        targets = res;
      }
    } catch {
      // Fall back to pure-JS path splitting on older desktop shells.
    }
  }
  if (targets.length === 0) {
    targets = resolveDroppedPathsFallback(cleanPaths);
  }

  const allowed: DesktopOpenCodeTarget[] = [];
  const skipped: string[] = [];
  for (const target of targets) {
    if (!target.filePath) {
      allowed.push(target);
      continue;
    }
    if (isParseableForCodeReader(target.filePath)) {
      allowed.push(target);
    } else {
      const base = target.filePath.replace(/\\/g, '/').split('/').pop() ?? target.filePath;
      skipped.push(base);
    }
  }

  if (allowed.length === 0) {
    return { opened: 0, skipped };
  }

  const details = buildOpenGitStudioDetails(allowed, nextOpenNonce(allowed.length));
  await waitForLocalRuntimeReady(3000);
  for (const detail of details) {
    addRecentWorkspaceRoot(detail.rootPath);
    openGitStudio(detail);
  }
  return { opened: allowed.length, skipped };
}

const MAX_BROWSER_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_BROWSER_DATAURL_BYTES = 10 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Opens browser HTML5-dropped files (without native paths) as virtual tabs
 * inside Code & Git Studio reader/preview mode.
 */
export async function openHtml5FilesInCodeReader(
  files: FileList | File[],
): Promise<{ opened: number; skipped: string[] }> {
  const arr = Array.from(files ?? []);
  if (arr.length === 0) return { opened: 0, skipped: [] };

  let opened = 0;
  const skipped: string[] = [];

  for (const file of arr) {
    if (!isParseableForCodeReader(file.name)) {
      skipped.push(file.name);
      continue;
    }
    const kind = getReaderPreviewKind(file.name);
    const isBinary = isBinaryReaderPreviewKind(kind);

    try {
      if (isBinary) {
        if (file.size > MAX_BROWSER_DATAURL_BYTES) {
          skipped.push(file.name);
          continue;
        }
        const dataUrl = await readFileAsDataUrl(file);
        openGitStudio({
          rootPath: '.',
          tab: 'reader',
          path: null,
          previewMode: true,
          openNonce: nextOpenNonce(),
          snippet: {
            code: '',
            suggestedPath: file.name,
            title: file.name,
            dataUrl,
            sizeBytes: file.size,
          },
        });
        opened += 1;
      } else {
        if (file.size > MAX_BROWSER_TEXT_BYTES) {
          skipped.push(file.name);
          continue;
        }
        const text = await file.text();
        openGitStudio({
          rootPath: '.',
          tab: 'reader',
          path: null,
          previewMode: kind !== null,
          previewMarkdown: isMarkdownFilePath(file.name),
          openNonce: nextOpenNonce(),
          snippet: {
            code: text,
            suggestedPath: file.name,
            title: file.name,
            sizeBytes: file.size,
          },
        });
        opened += 1;
      }
    } catch {
      skipped.push(file.name);
    }
  }

  return { opened, skipped };
}

export interface OpenAttachedFileInput {
  name: string;
  path?: string | null;
  content?: string | null;
}

function isAbsoluteLocalPath(p: string): boolean {
  return p.startsWith('/') || p.startsWith('~/') || /^[a-zA-Z]:[\\/]/.test(p);
}

function isPlaceholderAttachmentContent(content: string): boolean {
  return content.startsWith('[Binary attachment:') || content.startsWith('[Local folder:');
}

/**
 * Opens a chat-attached file (from the composer tray or a sent/optimistic message bubble)
 * in Code & Git Studio reader/preview mode, preferring the real disk path with fallback
 * to embedded attachment content when the file is virtual or no longer on disk.
 */
export async function openAttachedFileInCodeReader(
  input: OpenAttachedFileInput,
): Promise<boolean> {
  const name = input.name?.trim() || '';
  const rawPath = input.path?.trim() || '';
  const content = input.content ?? '';
  const trimmedContent = content.trim();

  if (rawPath && isAbsoluteLocalPath(rawPath)) {
    let targets: DesktopOpenCodeTarget[] = [];
    const tauri = getTauriInternals();
    if (tauri) {
      try {
        const res = await tauri.invoke<DesktopOpenCodeTarget[]>('resolve_open_code_targets_cmd', {
          paths: [rawPath],
        });
        if (Array.isArray(res) && res.length > 0) {
          targets = res;
        }
      } catch {
        // Fall back to pure-JS path splitting on older desktop shells.
      }
    }
    if (targets.length === 0) {
      targets = resolveDroppedPathsFallback([rawPath]);
    }

    const target = targets[0];
    if (target && (!target.filePath || isParseableForCodeReader(target.filePath))) {
      const details = buildOpenGitStudioDetails([target], nextOpenNonce());
      if (details.length > 0) {
        if (
          trimmedContent &&
          !isPlaceholderAttachmentContent(trimmedContent) &&
          target.filePath
        ) {
          const suggested = name || target.filePath;
          details[0].snippet = {
            code: content,
            suggestedPath: suggested,
            title: suggested,
            sizeBytes: content.length,
          };
        }
        await waitForLocalRuntimeReady(3000);
        addRecentWorkspaceRoot(details[0].rootPath);
        openGitStudio(details[0]);
        return true;
      }
    }
  }

  if (trimmedContent && !trimmedContent.startsWith('[Local folder:')) {
    const displayName = name || rawPath.replace(/\\/g, '/').split('/').pop() || 'attachment.txt';
    const kind = getReaderPreviewKind(displayName);
    openGitStudio({
      rootPath: '.',
      tab: 'reader',
      path: null,
      previewMode: kind !== null,
      previewMarkdown: isMarkdownFilePath(displayName),
      openNonce: nextOpenNonce(),
      snippet: {
        code: content,
        suggestedPath: displayName,
        title: displayName,
        sizeBytes: content.length,
      },
    });
    return true;
  }

  return false;
}

let retainedColdLaunchTargets: DesktopOpenCodeTarget[] = [];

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
    if (!Array.isArray(targets) || targets.length === 0) return;
    if (disposed) {
      retainedColdLaunchTargets.push(...targets);
      return;
    }
    const details = buildOpenGitStudioDetails(targets, nextOpenNonce(targets.length));
    if (details.length === 0) return;

    await waitForLocalRuntimeReady(5000);
    if (disposed) {
      retainedColdLaunchTargets.push(...targets);
      return;
    }

    for (const detail of details) {
      addRecentWorkspaceRoot(detail.rootPath);
      openGitStudio(detail);
    }
  };

  if (retainedColdLaunchTargets.length > 0) {
    const retained = retainedColdLaunchTargets.splice(0, retainedColdLaunchTargets.length);
    void dispatchTargets(retained);
  }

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
        if (disposed) {
          retainedColdLaunchTargets.push(...initial);
        } else {
          void dispatchTargets(initial);
        }
      }
    })
    .catch(() => {
      // Running against an older shell build without this command is safe to ignore.
    });

  return () => {
    disposed = true;
  };
}
