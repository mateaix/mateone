import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearExpiredCooldowns,
  clearSelectionCooldown,
  decodeCooldownKey,
  encodeCooldownKey,
  formatCooldownRemaining,
  getActiveCooldown,
  parseCooldownDurationMs,
  recordSelectionCooldown,
} from '../features/workspace/cooldownTracker';
import {
  pickNextFailoverSelection,
  resolveFailoverRetryTarget,
} from '../features/workspace/quotaFailover';

function installMockLocalStorage(): void {
  const store = new Map<string, string>();
  const mock = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    configurable: true,
    writable: true,
  });
}

describe('cooldownTracker and quotaFailover', () => {
  beforeEach(() => {
    installMockLocalStorage();
    localStorage.clear();
  });

  it('encodes and decodes selection cooldown keys round-trip', () => {
    const key = encodeCooldownKey('openai::gpt-5.4');
    expect(key).toBe('v1:openai%3A%3Agpt-5.4');
    expect(decodeCooldownKey(key)).toBe('openai::gpt-5.4');
  });

  it('parses Retry-After seconds, compound strings, and ISO timestamps', () => {
    const now = Date.UTC(2026, 11, 18, 0, 0, 0);
    expect(parseCooldownDurationMs('HTTP 429 Retry-After: 45', now)).toEqual({
      durationMs: 45_000,
      explicit: true,
    });
    expect(parseCooldownDurationMs('Please try again in 2m 10s', now)).toEqual({
      durationMs: 130_000,
      explicit: true,
    });
    expect(parseCooldownDurationMs('Usage limit resets at 2026-12-18T00:05:00Z', now)).toEqual({
      durationMs: 300_000,
      explicit: true,
    });
    expect(parseCooldownDurationMs('429 overloaded', now)).toEqual({
      durationMs: 60_000,
      explicit: false,
    });
  });

  it('skips cooling-down candidates and picks soonest-recovering fallback when all are hot', () => {
    const now = 1_000_000;
    const options = [
      { value: 'p1::m1', label: 'M1' },
      { value: 'p2::m2', label: 'M2' },
      { value: 'p3::m3', label: 'M3' },
    ];
    recordSelectionCooldown('p2::m2', 'Retry-After: 120', now);

    const target = resolveFailoverRetryTarget({
      error: new Error('429 rate limit exceeded, try again in 60s'),
      currentSelection: 'p1::m1',
      options,
      companionFallbacks: ['m2', 'm3'],
      nowMs: now,
    });
    expect(target?.value).toBe('p3::m3');
    expect(getActiveCooldown('p1::m1', now)?.untilMs).toBe(now + 60_000);

    // If p3::m3 is also placed on a longer cooldown, soonest expiring (p2::m2) wins
    recordSelectionCooldown('p3::m3', 'Retry-After: 300', now);
    const soonest = pickNextFailoverSelection({
      currentSelection: 'p1::m1',
      options,
      nowMs: now,
    });
    expect(soonest?.value).toBe('p2::m2');

    clearSelectionCooldown('p2::m2');
    expect(getActiveCooldown('p2::m2', now)).toBeNull();
    clearExpiredCooldowns(now + 400_000);
    expect(getActiveCooldown('p1::m1', now + 400_000)).toBeNull();
    expect(formatCooldownRemaining(65_000)).toBe('1m 05s');
  });
});
