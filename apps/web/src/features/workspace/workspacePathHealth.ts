import type { PathStatResult } from '../../lib/localRuntime';
import { normalizeExtraDirPath } from './extraDirsStore';

export type PathHealthStatus = 'ok' | 'missing' | 'not-dir';

export function isPathStale(status: PathHealthStatus | undefined): boolean {
  return status === 'missing' || status === 'not-dir';
}

/**
 * Checks directory existence with bounded concurrency.
 * Fails open: if an individual stat call throws (e.g. runtime temporarily offline),
 * no false "missing" status is recorded for that path.
 */
export async function probePathsExistence(
  paths: readonly string[],
  statFn: (path: string) => Promise<PathStatResult>,
  concurrency = 4,
): Promise<Record<string, PathHealthStatus>> {
  const uniqueMap = new Map<string, string>();
  for (const raw of paths) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '.') continue;
    const norm = normalizeExtraDirPath(trimmed);
    if (!norm || norm === '.' || uniqueMap.has(norm)) continue;
    uniqueMap.set(norm, trimmed);
  }

  const entries = Array.from(uniqueMap.entries());
  const results: Record<string, PathHealthStatus> = {};
  if (entries.length === 0) return results;

  const limit = Math.max(1, Math.min(concurrency, entries.length));
  let cursor = 0;

  const worker = async () => {
    while (cursor < entries.length) {
      const idx = cursor;
      cursor += 1;
      const [norm, original] = entries[idx];
      try {
        const res = await statFn(original);
        if (!res.exists) {
          results[norm] = 'missing';
        } else if (!res.is_dir) {
          results[norm] = 'not-dir';
        } else {
          results[norm] = 'ok';
        }
      } catch {
        // Fail open: do not mark as missing if stat endpoint is unreachable
      }
    }
  };

  await Promise.all(Array.from({ length: limit }, () => worker()));
  return results;
}
