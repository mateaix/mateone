export const USAGE_ACTIVITY_STORAGE_KEY = 'mateone.usage.dailyActivity.v1';
export const USAGE_ACTIVITY_SESSION_WATERMARK_KEY = 'mateone.usage.sessionWatermarks.v1';
export const USAGE_ACTIVITY_CHANGED_EVENT = 'mateone:usage-activity-changed';
const MAX_STORED_DAYS = 180;
const MAX_WATERMARK_SESSIONS = 200;

export interface DailyUsageBucket {
  turns: number;
  tokens: number;
  costUsd: number;
}

export interface HeatmapCell {
  dateKey: string;
  turns: number;
  tokens: number;
  costUsd: number;
  level: 0 | 1 | 2 | 3 | 4;
}

interface SessionWatermark {
  turns: number;
  tokens: number;
  costUsd: number;
  updatedAt: number;
}

export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function readDailyUsageMap(): Record<string, DailyUsageBucket> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(USAGE_ACTIVITY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, DailyUsageBucket> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !val || typeof val !== 'object') continue;
      const obj = val as Record<string, unknown>;
      out[key] = {
        turns: Math.max(0, Number(obj.turns) || 0),
        tokens: Math.max(0, Number(obj.tokens) || 0),
        costUsd: Math.max(0, Number(obj.costUsd) || 0),
      };
    }
    return out;
  } catch {
    return {};
  }
}

function pruneAndPersistUsageMap(map: Record<string, DailyUsageBucket>): Record<string, DailyUsageBucket> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - MAX_STORED_DAYS);
  const cutoffKey = toLocalDateKey(cutoff);
  const pruned: Record<string, DailyUsageBucket> = {};
  for (const [k, v] of Object.entries(map)) {
    if (k >= cutoffKey && (v.turns > 0 || v.tokens > 0 || v.costUsd > 0)) {
      pruned[k] = v;
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(USAGE_ACTIVITY_STORAGE_KEY, JSON.stringify(pruned));
      window.dispatchEvent(new CustomEvent(USAGE_ACTIVITY_CHANGED_EVENT));
    } catch {
      // ignore storage quota errors
    }
  }
  return pruned;
}

export function recordDailyUsage(delta: {
  dateKey?: string;
  turnsDelta?: number;
  tokensDelta?: number;
  costUsdDelta?: number;
}): Record<string, DailyUsageBucket> {
  const key = delta.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(delta.dateKey)
    ? delta.dateKey
    : toLocalDateKey();
  const turnsDelta = Math.max(0, delta.turnsDelta ?? 0);
  const tokensDelta = Math.max(0, delta.tokensDelta ?? 0);
  const costUsdDelta = Math.max(0, delta.costUsdDelta ?? 0);
  const map = readDailyUsageMap();
  if (turnsDelta === 0 && tokensDelta === 0 && costUsdDelta === 0) {
    return map;
  }
  const cur = map[key] ?? { turns: 0, tokens: 0, costUsd: 0 };
  map[key] = {
    turns: cur.turns + turnsDelta,
    tokens: cur.tokens + tokensDelta,
    costUsd: cur.costUsd + costUsdDelta,
  };
  return pruneAndPersistUsageMap(map);
}

function readWatermarks(): Record<string, SessionWatermark> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(USAGE_ACTIVITY_SESSION_WATERMARK_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, SessionWatermark>;
  } catch {
    return {};
  }
}

function writeWatermarks(map: Record<string, SessionWatermark>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map).sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0));
    const trimmed = Object.fromEntries(entries.slice(0, MAX_WATERMARK_SESSIONS));
    window.localStorage.setItem(USAGE_ACTIVITY_SESSION_WATERMARK_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function syncSessionActivitySnapshot(
  sessionId: string,
  totals: { turns: number; tokens: number; costUsd: number },
  dateKey?: string,
): void {
  if (!sessionId) return;
  const cleanTurns = Math.max(0, Math.floor(totals.turns || 0));
  const cleanTokens = Math.max(0, Math.floor(totals.tokens || 0));
  const cleanCost = Math.max(0, Number(totals.costUsd) || 0);
  const watermarks = readWatermarks();
  const prev = watermarks[sessionId];

  if (!prev) {
    // Record watermark baseline on first sight of an existing session only if empty,
    // otherwise capture positive initial turns cleanly once.
    watermarks[sessionId] = {
      turns: cleanTurns,
      tokens: cleanTokens,
      costUsd: cleanCost,
      updatedAt: Date.now(),
    };
    writeWatermarks(watermarks);
    if (cleanTurns > 0 || cleanTokens > 0 || cleanCost > 0) {
      recordDailyUsage({
        dateKey,
        turnsDelta: cleanTurns,
        tokensDelta: cleanTokens,
        costUsdDelta: cleanCost,
      });
    }
    return;
  }

  const turnsDelta = Math.max(0, cleanTurns - prev.turns);
  const tokensDelta = Math.max(0, cleanTokens - prev.tokens);
  const costUsdDelta = Math.max(0, cleanCost - prev.costUsd);

  if (turnsDelta > 0 || tokensDelta > 0 || costUsdDelta > 0) {
    watermarks[sessionId] = {
      turns: Math.max(prev.turns, cleanTurns),
      tokens: Math.max(prev.tokens, cleanTokens),
      costUsd: Math.max(prev.costUsd, cleanCost),
      updatedAt: Date.now(),
    };
    writeWatermarks(watermarks);
    recordDailyUsage({
      dateKey,
      turnsDelta,
      tokensDelta,
      costUsdDelta,
    });
  }
}

export function computeActivityLevel(turns: number, maxTurns: number): 0 | 1 | 2 | 3 | 4 {
  if (turns <= 0 || maxTurns <= 0) return 0;
  const ratio = turns / maxTurns;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function buildHeatmapCells(
  map: Record<string, DailyUsageBucket>,
  days = 84,
  referenceDate: Date = new Date(),
): HeatmapCell[] {
  const count = Math.max(7, Math.floor(days));
  const raw: Array<{ dateKey: string; turns: number; tokens: number; costUsd: number }> = [];
  let maxTurns = 0;
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
    d.setDate(d.getDate() - i);
    const dateKey = toLocalDateKey(d);
    const bucket = map[dateKey];
    const turns = bucket?.turns ?? 0;
    const tokens = bucket?.tokens ?? 0;
    const costUsd = bucket?.costUsd ?? 0;
    if (turns > maxTurns) maxTurns = turns;
    raw.push({ dateKey, turns, tokens, costUsd });
  }
  return raw.map((item) => ({
    ...item,
    level: computeActivityLevel(item.turns, maxTurns),
  }));
}

export function summarizeUsageActivity(cells: readonly HeatmapCell[]) {
  let totalTurns = 0;
  let totalTokens = 0;
  let totalCostUsd = 0;
  let activeDays = 0;
  for (const c of cells) {
    totalTurns += c.turns;
    totalTokens += c.tokens;
    totalCostUsd += c.costUsd;
    if (c.turns > 0 || c.tokens > 0) activeDays += 1;
  }
  let currentStreak = 0;
  for (let i = cells.length - 1; i >= 0; i -= 1) {
    if (cells[i].turns > 0 || cells[i].tokens > 0) {
      currentStreak += 1;
    } else if (i < cells.length - 1) {
      break;
    }
  }
  const last7Days = cells.slice(-7);
  return { totalTurns, totalTokens, totalCostUsd, activeDays, currentStreak, last7Days };
}
