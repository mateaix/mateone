import { useEffect, useSyncExternalStore } from 'react';

export const STOP_SETTLE_MS = 10_000;

interface PendingStopEntry {
  timerId: ReturnType<typeof setTimeout> | null;
}

const pendingStops = new Map<string, PendingStopEntry>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isStopPending(key: string): boolean {
  return pendingStops.has(key);
}

export function clearPendingStop(key: string): void {
  const entry = pendingStops.get(key);
  if (!entry) return;
  if (entry.timerId !== null) {
    clearTimeout(entry.timerId);
  }
  pendingStops.delete(key);
  notifyListeners();
}

export function trackStop(key: string, settleMs = STOP_SETTLE_MS): () => void {
  const existing = pendingStops.get(key);
  if (existing) {
    return () => {
      clearPendingStop(key);
    };
  }
  const timerId =
    settleMs > 0 && Number.isFinite(settleMs)
      ? setTimeout(() => {
          clearPendingStop(key);
        }, settleMs)
      : null;
  pendingStops.set(key, { timerId });
  notifyListeners();
  return () => {
    clearPendingStop(key);
  };
}

export function useStopPending(
  key: string | null | undefined,
  stillRunning = true,
): boolean {
  const pending = useSyncExternalStore(
    subscribe,
    () => (key ? pendingStops.has(key) : false),
    () => false,
  );

  useEffect(() => {
    if (key && !stillRunning && pendingStops.has(key)) {
      clearPendingStop(key);
    }
  }, [key, stillRunning]);

  return pending;
}

export function resetPendingStopsForTests(): void {
  for (const entry of pendingStops.values()) {
    if (entry.timerId !== null) {
      clearTimeout(entry.timerId);
    }
  }
  pendingStops.clear();
  notifyListeners();
}
