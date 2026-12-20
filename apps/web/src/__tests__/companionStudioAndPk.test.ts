import { beforeEach, describe, expect, it } from 'vitest';
import {
  getCompanionStats,
  recordCompanionProbe,
  recordCompanionTurn,
} from '../features/bots/companionStatsStore';
import {
  consumePendingCompanionPk,
  launchCompanionPk,
} from '../features/bots/CompanionPkPickerPopover';
import { HARNESS_OPTIONS } from '../features/workspace/workspaceTypes';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => { store.delete(key); },
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
  };
}

describe('Round 2: Companion telemetry, 30-CLI coverage, and Companion PK', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage(), configurable: true, writable: true });
    Object.defineProperty(globalThis, 'sessionStorage', { value: createMemoryStorage(), configurable: true, writable: true });
    localStorage.clear();
    sessionStorage.clear();
  });

  it('tracks turns, average latency, and probe results per companion', () => {
    expect(getCompanionStats('bot_a').turns).toBe(0);

    recordCompanionTurn('bot_a', 1000);
    const afterTwo = recordCompanionTurn('bot_a', 500);
    expect(afterTwo.turns).toBe(2);
    expect(afterTwo.avgLatencyMs).toBe(750);
    expect(afterTwo.lastActiveAt).toBeTruthy();

    const afterProbe = recordCompanionProbe('bot_a', {
      status: 'ok',
      latencyMs: 320,
      engine: 'codex',
    });
    expect(afterProbe.lastProbeStatus).toBe('ok');
    expect(afterProbe.lastProbeLatencyMs).toBe(320);
    expect(afterProbe.lastProbeEngine).toBe('codex');
    expect(afterProbe.lastProbeError).toBeNull();
  });

  it('stores and consumes a pending Companion vs Companion PK pairing', () => {
    launchCompanionPk(
      { id: 'b1', name: 'Architect', defaultHarness: 'claude-code', defaultModel: null },
      { id: 'b2', name: 'Reviewer', defaultHarness: 'codex', defaultModel: 'o3' },
    );
    const consumed = consumePendingCompanionPk();
    expect(consumed?.leftBotId).toBe('b1');
    expect(consumed?.leftHarness).toBe('claude-code');
    expect(consumed?.rightBotId).toBe('b2');
    expect(consumed?.rightModel).toBe('o3');
    // Consumed once
    expect(consumePendingCompanionPk()).toBeNull();
  });

  it('exposes the full 30+ coding CLI harness list for companion pickers', () => {
    expect(HARNESS_OPTIONS.length).toBeGreaterThanOrEqual(30);
    const ids = new Set(HARNESS_OPTIONS.map((h) => h.id));
    expect(ids.has('kiro')).toBe(true);
    expect(ids.has('roo-code')).toBe(true);
    expect(ids.has('plandex')).toBe(true);
    expect(ids.has('goose')).toBe(true);
  });
});
