import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { costAutopilotApi, DEFAULT_AUTOPILOT_CONFIG } from '../lib/costAutopilot';
import { DEFAULT_DLP_CONFIG, dlpGuardApi } from '../lib/dlpGuard';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

describe('FinOps 2.0 & DLP Guard API clients', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      location: { origin: 'http://127.0.0.1:5173' },
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('persists DLP config in offline fallback when bridge is unreachable', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('offline'));

    const initial = await dlpGuardApi.getSummary();
    expect(initial.fromBridge).toBe(false);
    expect(initial.summary.config.action).toBe('redact');

    const updated = await dlpGuardApi.updateConfig({
      ...DEFAULT_DLP_CONFIG,
      action: 'block',
      customTerms: ['Project-Nebula'],
    });
    expect(updated.fromBridge).toBe(false);
    expect(updated.config.action).toBe('block');

    const reloaded = await dlpGuardApi.getSummary();
    expect(reloaded.summary.config.action).toBe('block');
    expect(reloaded.summary.config.customTerms).toEqual(['Project-Nebula']);
  });

  it('handles FinOps 2.0 budget circuit breaker defaults in offline mode', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('offline'));

    const summaryRes = await costAutopilotApi.getSummary();
    expect(summaryRes.fromBridge).toBe(false);
    expect(summaryRes.summary.budgetState).toBe('healthy');
    expect(summaryRes.summary.config.budgetHardAction).toBe('downgrade');
    expect(summaryRes.summary.config.budgetWarningPct).toBe(80);

    const updated = await costAutopilotApi.updateConfig({
      ...DEFAULT_AUTOPILOT_CONFIG,
      budgetHardAction: 'block_cloud',
      monthlyBudgetUsd: 50,
    });
    expect(updated.config.budgetHardAction).toBe('block_cloud');

    const reloaded = await costAutopilotApi.resetLedger();
    expect(reloaded.summary.budgetState).toBe('healthy');
    expect(reloaded.summary.monthlyBudgetRemainingUsd).toBe(50);
  });
});
