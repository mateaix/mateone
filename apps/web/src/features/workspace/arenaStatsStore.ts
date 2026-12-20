export const ARENA_STATS_STORAGE_KEY = 'mateone.arena.stats.v1';
const MAX_TRACKED_MODELS = 30;

export interface ArenaModelStat {
  label: string;
  wins: number;
  losses: number;
  ties?: number;
  updatedAt: number;
}

export type ArenaStatsMap = Record<string, ArenaModelStat>;

function sanitizeStats(raw: unknown): ArenaStatsMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: ArenaStatsMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!k.trim() || !v || typeof v !== 'object') continue;
    const item = v as Partial<ArenaModelStat>;
    const wins = Number.isFinite(item.wins) ? Math.max(0, Math.floor(item.wins as number)) : 0;
    const losses = Number.isFinite(item.losses) ? Math.max(0, Math.floor(item.losses as number)) : 0;
    const ties = Number.isFinite(item.ties) ? Math.max(0, Math.floor(item.ties as number)) : 0;
    if (wins === 0 && losses === 0 && ties === 0) continue;
    out[k] = {
      label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : k,
      wins,
      losses,
      ...(ties > 0 ? { ties } : {}),
      updatedAt: Number.isFinite(item.updatedAt) ? (item.updatedAt as number) : 0,
    };
  }
  return out;
}

export function readArenaStats(): ArenaStatsMap {
  try {
    const raw = window.localStorage.getItem(ARENA_STATS_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeStats(JSON.parse(raw));
  } catch {
    return {};
  }
}

function writeArenaStats(stats: ArenaStatsMap): void {
  try {
    window.localStorage.setItem(ARENA_STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function recordArenaWin(winnerLabel: string, loserLabel: string): ArenaStatsMap {
  const winnerKey = winnerLabel.trim();
  const loserKey = loserLabel.trim();
  if (!winnerKey) return readArenaStats();

  const now = Date.now();
  const current = readArenaStats();
  const prevWin = current[winnerKey] ?? { label: winnerKey, wins: 0, losses: 0, updatedAt: now };
  current[winnerKey] = {
    label: winnerKey,
    wins: prevWin.wins + 1,
    losses: prevWin.losses,
    updatedAt: now,
  };

  if (loserKey && loserKey !== winnerKey) {
    const prevLoss = current[loserKey] ?? { label: loserKey, wins: 0, losses: 0, updatedAt: now };
    current[loserKey] = {
      label: loserKey,
      wins: prevLoss.wins,
      losses: prevLoss.losses + 1,
      updatedAt: now,
    };
  }

  const entries = Object.entries(current).sort((a, b) => {
    if (b[1].wins !== a[1].wins) return b[1].wins - a[1].wins;
    return b[1].updatedAt - a[1].updatedAt;
  });
  const trimmed: ArenaStatsMap = {};
  for (const [k, v] of entries.slice(0, MAX_TRACKED_MODELS)) {
    trimmed[k] = v;
  }
  writeArenaStats(trimmed);
  return trimmed;
}

export function recordArenaTie(labelA: string, labelB: string): ArenaStatsMap {
  const keyA = labelA.trim();
  const keyB = labelB.trim();
  if (!keyA || !keyB || keyA === keyB) return readArenaStats();

  const now = Date.now();
  const current = readArenaStats();
  for (const key of [keyA, keyB]) {
    const prev = current[key] ?? { label: key, wins: 0, losses: 0, ties: 0, updatedAt: now };
    current[key] = {
      label: key,
      wins: prev.wins,
      losses: prev.losses,
      ties: (prev.ties ?? 0) + 1,
      updatedAt: now,
    };
  }
  const entries = Object.entries(current).sort((a, b) => {
    if (b[1].wins !== a[1].wins) return b[1].wins - a[1].wins;
    return b[1].updatedAt - a[1].updatedAt;
  });
  const trimmed: ArenaStatsMap = {};
  for (const [k, v] of entries.slice(0, MAX_TRACKED_MODELS)) {
    trimmed[k] = v;
  }
  writeArenaStats(trimmed);
  return trimmed;
}

export function clearArenaStats(): void {
  try {
    window.localStorage.removeItem(ARENA_STATS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function formatTopArenaLeaders(stats: ArenaStatsMap, max = 3): ArenaModelStat[] {
  return Object.values(stats)
    .filter((s) => s.wins > 0 || s.losses > 0 || (s.ties ?? 0) > 0)
    .sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      const rateA = a.wins / Math.max(1, a.wins + a.losses + (a.ties ?? 0));
      const rateB = b.wins / Math.max(1, b.wins + b.losses + (b.ties ?? 0));
      if (rateB !== rateA) return rateB - rateA;
      return b.updatedAt - a.updatedAt;
    })
    .slice(0, max);
}
