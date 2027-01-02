import { useSyncExternalStore } from 'react';

const inFlightDecisions = new Map<string, string>();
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

export function getDecisionInFlight(key: string): string | null {
  return inFlightDecisions.get(key) ?? null;
}

export function beginDecisionInFlight(key: string, action: string): () => void {
  inFlightDecisions.set(key, action);
  notifyListeners();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (inFlightDecisions.get(key) === action) {
      inFlightDecisions.delete(key);
      notifyListeners();
    }
  };
}

export function useDecisionInFlight(key: string | null | undefined): string | null {
  return useSyncExternalStore(
    subscribe,
    () => (key ? inFlightDecisions.get(key) ?? null : null),
    () => null,
  );
}

export function resetDecisionsInFlightForTests(): void {
  inFlightDecisions.clear();
  notifyListeners();
}
