import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_NOTIFICATION_PREFS,
  readNotificationPreferences,
  resetNotificationCooldowns,
  shouldDeliverNotification,
  writeNotificationPreferences,
} from '../lib/notifications';

function installMockLocalStorage(): void {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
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
        store.set(k, String(v));
      },
    },
    configurable: true,
    writable: true,
  });
}

describe('notifications preferences and burst dedupe', () => {
  beforeEach(() => {
    installMockLocalStorage();
    localStorage.clear();
    resetNotificationCooldowns();
  });

  it('persists and reads notification preferences cleanly', () => {
    expect(readNotificationPreferences()).toEqual(DEFAULT_NOTIFICATION_PREFS);
    const updated = {
      ...DEFAULT_NOTIFICATION_PREFS,
      soundEnabled: true,
      onlyWhenBackgrounded: false,
    };
    writeNotificationPreferences(updated);
    expect(readNotificationPreferences()).toEqual(updated);
  });

  it('enforces background gating, event toggles, and burst deduplication', () => {
    const prefs = { ...DEFAULT_NOTIFICATION_PREFS };
    // Foreground suppressed when onlyWhenBackgrounded is true
    expect(
      shouldDeliverNotification(prefs, 'complete', {
        backgrounded: false,
        dedupeKey: 'sess:1',
        nowMs: 1000,
      }),
    ).toBe(false);

    // First background event passes; immediate duplicate within 2500ms is deduped
    expect(
      shouldDeliverNotification(prefs, 'complete', {
        backgrounded: true,
        dedupeKey: 'sess:1',
        nowMs: 1000,
      }),
    ).toBe(true);
    expect(
      shouldDeliverNotification(prefs, 'complete', {
        backgrounded: true,
        dedupeKey: 'sess:1',
        nowMs: 2000,
      }),
    ).toBe(false);
    expect(
      shouldDeliverNotification(prefs, 'complete', {
        backgrounded: true,
        dedupeKey: 'sess:1',
        nowMs: 5000,
      }),
    ).toBe(true);
  });
});
