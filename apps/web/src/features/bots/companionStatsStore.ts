export type CompanionProbeStatus = 'ok' | 'error';

export interface CompanionStatsEntry {
  turns: number;
  lastActiveAt: number | null;
  totalLatencyMs: number;
  avgLatencyMs: number | null;
  lastProbeStatus: CompanionProbeStatus | null;
  lastProbeLatencyMs: number | null;
  lastProbeEngine: string | null;
  lastProbeError: string | null;
  lastProbeAt: number | null;
}

export const COMPANION_STATS_STORAGE_KEY = 'mateone.companion.stats.v1';
export const COMPANION_STATS_UPDATED_EVENT = 'mateone:companion-stats-updated';

const EMPTY_STATS: CompanionStatsEntry = {
  turns: 0,
  lastActiveAt: null,
  totalLatencyMs: 0,
  avgLatencyMs: null,
  lastProbeStatus: null,
  lastProbeLatencyMs: null,
  lastProbeEngine: null,
  lastProbeError: null,
  lastProbeAt: null,
};

function readAllStats(): Record<string, CompanionStatsEntry> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(COMPANION_STATS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CompanionStatsEntry>;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllStats(map: Record<string, CompanionStatsEntry>, botId: string): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(COMPANION_STATS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore storage quota errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(COMPANION_STATS_UPDATED_EVENT, { detail: { botId } }));
  }
}

export function getCompanionStats(botId: string | null | undefined): CompanionStatsEntry {
  if (!botId) return { ...EMPTY_STATS };
  const all = readAllStats();
  return all[botId] ? { ...EMPTY_STATS, ...all[botId] } : { ...EMPTY_STATS };
}

export function recordCompanionTurn(botId: string, latencyMs?: number): CompanionStatsEntry {
  const all = readAllStats();
  const prev = all[botId] ? { ...EMPTY_STATS, ...all[botId] } : { ...EMPTY_STATS };
  const safeLatency = typeof latencyMs === 'number' && latencyMs > 0 ? Math.round(latencyMs) : 0;
  const turns = prev.turns + 1;
  const totalLatencyMs = prev.totalLatencyMs + safeLatency;
  const next: CompanionStatsEntry = {
    ...prev,
    turns,
    lastActiveAt: Date.now(),
    totalLatencyMs,
    avgLatencyMs: safeLatency > 0 ? Math.round(totalLatencyMs / turns) : prev.avgLatencyMs,
  };
  all[botId] = next;
  writeAllStats(all, botId);
  return next;
}

export function recordCompanionProbe(
  botId: string,
  result: {
    status: CompanionProbeStatus;
    latencyMs: number;
    engine: string;
    error?: string | null;
  },
): CompanionStatsEntry {
  const all = readAllStats();
  const prev = all[botId] ? { ...EMPTY_STATS, ...all[botId] } : { ...EMPTY_STATS };
  const next: CompanionStatsEntry = {
    ...prev,
    lastProbeStatus: result.status,
    lastProbeLatencyMs: Math.max(0, Math.round(result.latencyMs)),
    lastProbeEngine: result.engine,
    lastProbeError: result.error ? result.error.slice(0, 200) : null,
    lastProbeAt: Date.now(),
  };
  all[botId] = next;
  writeAllStats(all, botId);
  return next;
}
