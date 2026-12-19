import { getConnectionConfig } from './connection';

export type AutopilotMode = 'balanced' | 'max_savings' | 'privacy_first' | 'max_quality';
export type RouteTier = 'local-free' | 'economy-cloud' | 'frontier-cloud' | 'semantic-cache';
export type BudgetHardAction = 'warn_only' | 'downgrade' | 'block_cloud';
export type BudgetState = 'healthy' | 'warning' | 'exceeded';

export interface CostAutopilotConfig {
  enabled: boolean;
  mode: AutopilotMode;
  monthlyBudgetUsd: number;
  budgetWarningPct: number;
  budgetHardAction: BudgetHardAction;
  preferLocalForSimple: boolean;
  privacyPinLocal: boolean;
  semanticCacheEnabled: boolean;
  baselineModel: string;
  enterprisePolicySource?: string | null;
  enterprisePolicySyncedAtMs?: number | null;
}

export interface AutopilotDecideRequest {
  prompt: string;
  requestedModel?: string;
  requestedProvider?: string;
  hasTools?: boolean;
  hasImages?: boolean;
}

export interface AutopilotRouteDecision {
  recommendedModel: string;
  recommendedProvider: string;
  tier: RouteTier;
  reason: string;
  privacyTriggered: boolean;
  privacySignals: string[];
  complexity: 'simple' | 'medium' | 'complex' | string;
  estimatedActualCostUsd: number;
  estimatedBaselineCostUsd: number;
  estimatedSavedUsd: number;
  wouldOverride: boolean;
  localAvailable: boolean;
  budgetState?: BudgetState | string;
  budgetEnforced?: boolean;
  dlpAction?: string | null;
}

export interface RecordTurnRequest {
  model: string;
  provider?: string;
  inputTokens: number;
  outputTokens: number;
  cacheHit?: boolean;
  privacyRouted?: boolean;
  tier?: string;
  reason?: string;
}

export interface AutopilotEvent {
  id: string;
  timestampMs: number;
  date: string;
  model: string;
  provider: string;
  tier: string;
  inputTokens: number;
  outputTokens: number;
  actualCostUsd: number;
  baselineCostUsd: number;
  savedUsd: number;
  cacheHit: boolean;
  privacyRouted: boolean;
  reason: string;
}

export interface DailySavingsBucket {
  date: string;
  actualCostUsd: number;
  baselineCostUsd: number;
  savedUsd: number;
  turns: number;
}

export interface AutopilotCacheView {
  entries: number;
  hits: number;
  semanticHits: number;
  misses: number;
}

export interface AutopilotSummary {
  config: CostAutopilotConfig;
  totalActualUsd: number;
  totalBaselineUsd: number;
  totalSavedUsd: number;
  savingsPct: number;
  budgetUsedPct: number;
  budgetState: BudgetState | string;
  monthlyBudgetRemainingUsd: number;
  totalTurns: number;
  localTurns: number;
  economyTurns: number;
  frontierTurns: number;
  cacheHitTurns: number;
  privacyPinnedTurns: number;
  budgetDowngradedTurns: number;
  dlpProtectedTurns: number;
  cacheHitRatePct: number;
  estimatedMonthlyRunRateUsd: number;
  estimatedMonthlySavingsUsd: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  cacheStats: AutopilotCacheView;
  daily: DailySavingsBucket[];
  recentEvents: AutopilotEvent[];
}

export const DEFAULT_AUTOPILOT_CONFIG: CostAutopilotConfig = {
  enabled: true,
  mode: 'balanced',
  monthlyBudgetUsd: 30,
  budgetWarningPct: 80,
  budgetHardAction: 'downgrade',
  preferLocalForSimple: true,
  privacyPinLocal: true,
  semanticCacheEnabled: true,
  baselineModel: 'claude-sonnet-5-5',
  enterprisePolicySource: null,
  enterprisePolicySyncedAtMs: null,
};

const FALLBACK_STORAGE_KEY = 'mateone.autopilot.fallback.v1';

function bridgeBaseUrl(): string {
  return (getConnectionConfig().localBridgeUrl || 'http://127.0.0.1:8081').replace(/\/+$/, '');
}

function readFallbackSummary(): AutopilotSummary {
  try {
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as AutopilotSummary;
    }
  } catch {
    // ignore storage failures
  }
  return {
    config: { ...DEFAULT_AUTOPILOT_CONFIG },
    totalActualUsd: 0,
    totalBaselineUsd: 0,
    totalSavedUsd: 0,
    savingsPct: 0,
    budgetUsedPct: 0,
    budgetState: 'healthy',
    monthlyBudgetRemainingUsd: DEFAULT_AUTOPILOT_CONFIG.monthlyBudgetUsd,
    totalTurns: 0,
    localTurns: 0,
    economyTurns: 0,
    frontierTurns: 0,
    cacheHitTurns: 0,
    privacyPinnedTurns: 0,
    budgetDowngradedTurns: 0,
    dlpProtectedTurns: 0,
    cacheHitRatePct: 0,
    estimatedMonthlyRunRateUsd: 0,
    estimatedMonthlySavingsUsd: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    cacheStats: { entries: 0, hits: 0, semanticHits: 0, misses: 0 },
    daily: [],
    recentEvents: [],
  };
}

function writeFallbackSummary(summary: AutopilotSummary): void {
  try {
    localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(summary));
  } catch {
    // ignore storage failures
  }
}

async function fetchBridgeJson<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${bridgeBaseUrl()}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export const costAutopilotApi = {
  async getSummary(): Promise<{ summary: AutopilotSummary; fromBridge: boolean }> {
    try {
      const summary = await fetchBridgeJson<AutopilotSummary>('/v1/autopilot/summary');
      writeFallbackSummary(summary);
      return { summary, fromBridge: true };
    } catch {
      return { summary: readFallbackSummary(), fromBridge: false };
    }
  },

  async updateConfig(
    config: CostAutopilotConfig,
  ): Promise<{ config: CostAutopilotConfig; fromBridge: boolean }> {
    try {
      const saved = await fetchBridgeJson<CostAutopilotConfig>('/v1/autopilot/config', {
        method: 'PUT',
        body: JSON.stringify(config),
      });
      const fallback = readFallbackSummary();
      writeFallbackSummary({ ...fallback, config: saved });
      return { config: saved, fromBridge: true };
    } catch {
      const fallback = readFallbackSummary();
      writeFallbackSummary({ ...fallback, config });
      return { config, fromBridge: false };
    }
  },

  async decideRoute(req: AutopilotDecideRequest): Promise<AutopilotRouteDecision | null> {
    try {
      return await fetchBridgeJson<AutopilotRouteDecision>('/v1/autopilot/decide', {
        method: 'POST',
        body: JSON.stringify(req),
      });
    } catch {
      return null;
    }
  },

  async recordTurn(req: RecordTurnRequest): Promise<AutopilotEvent | null> {
    try {
      return await fetchBridgeJson<AutopilotEvent>('/v1/autopilot/record', {
        method: 'POST',
        body: JSON.stringify(req),
      });
    } catch {
      return null;
    }
  },

  async resetLedger(): Promise<{ summary: AutopilotSummary; fromBridge: boolean }> {
    try {
      const summary = await fetchBridgeJson<AutopilotSummary>('/v1/autopilot/reset', {
        method: 'POST',
      });
      writeFallbackSummary(summary);
      return { summary, fromBridge: true };
    } catch {
      const fallback = readFallbackSummary();
      const empty: AutopilotSummary = {
        ...fallback,
        totalActualUsd: 0,
        totalBaselineUsd: 0,
        totalSavedUsd: 0,
        savingsPct: 0,
        budgetUsedPct: 0,
        budgetState: 'healthy',
        monthlyBudgetRemainingUsd: fallback.config.monthlyBudgetUsd,
        totalTurns: 0,
        localTurns: 0,
        economyTurns: 0,
        frontierTurns: 0,
        cacheHitTurns: 0,
        privacyPinnedTurns: 0,
        budgetDowngradedTurns: 0,
        dlpProtectedTurns: 0,
        cacheHitRatePct: 0,
        estimatedMonthlyRunRateUsd: 0,
        estimatedMonthlySavingsUsd: 0,
        totalInputTokens: 0,
        totalOutputTokens: 0,
        daily: [],
        recentEvents: [],
      };
      writeFallbackSummary(empty);
      return { summary: empty, fromBridge: false };
    }
  },
};
