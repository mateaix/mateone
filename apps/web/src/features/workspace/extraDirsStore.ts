export const EXTRA_DIRS_STORAGE_KEY = 'mateone.workspace.extraDirs.v1';
export const EXTRA_DIRS_CHANGED_EVENT = 'mateone:extra-dirs-changed';
export const MAX_EXTRA_DIRS = 8;

type ExtraDirsMap = Record<string, string[]>;

export function normalizeExtraDirPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed === '/') return '/';
  return trimmed.replace(/[\\/]+$/, '');
}

export function basenameOfDir(raw: string): string {
  const cleaned = normalizeExtraDirPath(raw);
  if (!cleaned) return raw || '/';
  if (cleaned === '/') return '/';
  const parts = cleaned.split(/[\\/]/);
  return parts[parts.length - 1] || cleaned;
}

function readAllExtraDirsMap(): ExtraDirsMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(EXTRA_DIRS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ExtraDirsMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const key = normalizeExtraDirPath(k);
      if (!key || !Array.isArray(v)) continue;
      out[key] = v
        .filter((item): item is string => typeof item === 'string')
        .map(normalizeExtraDirPath)
        .filter((p) => p.length > 0 && p !== key)
        .slice(0, MAX_EXTRA_DIRS);
    }
    return out;
  } catch {
    return {};
  }
}

function writeAllExtraDirsMap(map: ExtraDirsMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXTRA_DIRS_STORAGE_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent(EXTRA_DIRS_CHANGED_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function readExtraDirs(workspaceRoot: string): string[] {
  const rootKey = normalizeExtraDirPath(workspaceRoot);
  if (!rootKey) return [];
  const map = readAllExtraDirsMap();
  return map[rootKey] ?? [];
}

export function addExtraDir(workspaceRoot: string, dirPath: string): string[] {
  const rootKey = normalizeExtraDirPath(workspaceRoot);
  const candidate = normalizeExtraDirPath(dirPath);
  if (!rootKey) return [];
  const map = readAllExtraDirsMap();
  const existing = map[rootKey] ?? [];
  if (!candidate || candidate === rootKey) {
    return existing;
  }
  const next = [candidate, ...existing.filter((p) => p !== candidate)].slice(0, MAX_EXTRA_DIRS);
  map[rootKey] = next;
  writeAllExtraDirsMap(map);
  return next;
}

export function removeExtraDir(workspaceRoot: string, dirPath: string): string[] {
  const rootKey = normalizeExtraDirPath(workspaceRoot);
  const target = normalizeExtraDirPath(dirPath);
  if (!rootKey) return [];
  const map = readAllExtraDirsMap();
  const existing = map[rootKey] ?? [];
  const next = existing.filter((p) => p !== target);
  if (next.length > 0) {
    map[rootKey] = next;
  } else {
    delete map[rootKey];
  }
  writeAllExtraDirsMap(map);
  return next;
}

export function serializeExtraDirTags(dirs: readonly string[]): string {
  return dirs
    .map(normalizeExtraDirPath)
    .filter(Boolean)
    .map((dir) => {
      const escaped = dir.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
      return `<extra-dir path="${escaped}">Additional workspace directory available for cross-repo reference.</extra-dir>`;
    })
    .join('\n\n');
}
