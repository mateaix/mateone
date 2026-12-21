import { basenameOfDir, normalizeExtraDirPath } from './extraDirsStore';

export const FAVORITE_WORKSPACE_ROOTS_KEY = 'mateone.workspace.favoriteRoots.v1';
export const FAVORITE_ROOTS_CHANGED_EVENT = 'mateone:workspace-favorites-changed';
const MAX_FAVORITE_ROOTS = 24;

export interface FavoriteWorkspaceRoot {
  path: string;
  name: string;
  pinnedAt: number;
}

export interface WorkspaceCandidateRoot {
  path: string;
  name: string;
  pinned: boolean;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      const store = (globalThis as { localStorage?: Storage }).localStorage;
      return store ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

function emitFavoritesChanged(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(FAVORITE_ROOTS_CHANGED_EVENT));
  }
}

export function getFavoriteWorkspaceRoots(): FavoriteWorkspaceRoot[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(FAVORITE_WORKSPACE_ROOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is FavoriteWorkspaceRoot =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as FavoriteWorkspaceRoot).path === 'string' &&
          (item as FavoriteWorkspaceRoot).path.trim().length > 0 &&
          (item as FavoriteWorkspaceRoot).path.trim() !== '.',
      )
      .slice(0, MAX_FAVORITE_ROOTS);
  } catch {
    return [];
  }
}

function writeFavoriteWorkspaceRoots(next: FavoriteWorkspaceRoot[]): FavoriteWorkspaceRoot[] {
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(FAVORITE_WORKSPACE_ROOTS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  emitFavoritesChanged();
  return next;
}

export function isFavoriteWorkspaceRoot(folderPath: string): boolean {
  const target = normalizeExtraDirPath(folderPath);
  if (!target || target === '.') return false;
  return getFavoriteWorkspaceRoots().some((r) => normalizeExtraDirPath(r.path) === target);
}

export function toggleFavoriteWorkspaceRoot(folderPath: string): FavoriteWorkspaceRoot[] {
  const clean = folderPath.trim();
  if (!clean || clean === '.') return getFavoriteWorkspaceRoots();
  const norm = normalizeExtraDirPath(clean);
  const current = getFavoriteWorkspaceRoots();
  const exists = current.some((r) => normalizeExtraDirPath(r.path) === norm);
  if (exists) {
    return writeFavoriteWorkspaceRoots(
      current.filter((r) => normalizeExtraDirPath(r.path) !== norm),
    );
  }
  const next: FavoriteWorkspaceRoot[] = [
    { path: clean, name: basenameOfDir(clean), pinnedAt: Date.now() },
    ...current,
  ].slice(0, MAX_FAVORITE_ROOTS);
  return writeFavoriteWorkspaceRoots(next);
}

export function removeFavoriteWorkspaceRoot(folderPath: string): FavoriteWorkspaceRoot[] {
  const norm = normalizeExtraDirPath(folderPath);
  return writeFavoriteWorkspaceRoots(
    getFavoriteWorkspaceRoots().filter((r) => normalizeExtraDirPath(r.path) !== norm),
  );
}

/**
 * Merges pinned favorites and recent projects into a deduplicated list with pinned items first,
 * excluding pure-chat root (`.`) and any paths in `excludedPaths`.
 */
export function mergePinnedAndRecentRoots(
  favorites: ReadonlyArray<{ path: string; name: string }>,
  recents: ReadonlyArray<{ path: string; name: string }>,
  excludedPaths: ReadonlyArray<string>,
): WorkspaceCandidateRoot[] {
  const excluded = new Set(
    excludedPaths.map((p) => normalizeExtraDirPath(p)).filter(Boolean),
  );
  const seen = new Set<string>();
  const result: WorkspaceCandidateRoot[] = [];

  for (const fav of favorites) {
    const norm = normalizeExtraDirPath(fav.path);
    if (!norm || norm === '.' || excluded.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    result.push({ path: fav.path, name: fav.name || basenameOfDir(fav.path), pinned: true });
  }

  for (const rec of recents) {
    const norm = normalizeExtraDirPath(rec.path);
    if (!norm || norm === '.' || excluded.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    result.push({ path: rec.path, name: rec.name || basenameOfDir(rec.path), pinned: false });
  }

  return result;
}
