import type { TurnEndOutcome, TurnStopTrigger } from './turnEndClassifier';

export type GoalDispatchPhase = 'attempting' | 'accepted';

export type RestoredGoalAttemptClassification =
  | 'ordinary'
  | 'settle-accepted'
  | 'manual-review';

export interface GoalDispatchAttemptRecord {
  attemptId: string;
  sessionId: string;
  goalId: string;
  turnNumber: number;
  phase: GoalDispatchPhase;
  startedAt: number;
  acceptedAt?: number;
}

export interface GoalTurnHistoryEntry {
  id: string;
  goalId: string;
  sessionId: string;
  turnNumber: number;
  outcome: TurnEndOutcome;
  trigger?: TurnStopTrigger;
  tokensUsed: number;
  verdictStatus?: string | null;
  reason?: string | null;
  recordedAt: number;
}

interface GoalLedgerState {
  attempts: Record<string, GoalDispatchAttemptRecord>;
  history: Record<string, GoalTurnHistoryEntry[]>;
}

export const GOAL_ATTEMPT_LEDGER_STORAGE_KEY = 'mateone.goalAttemptLedger.v1';
export const GOAL_ATTEMPT_LEDGER_UPDATED_EVENT = 'mateone:goal-attempt-ledger-updated';
const MAX_HISTORY_PER_GOAL = 50;

let memoryFallback: GoalLedgerState = { attempts: {}, history: {} };

function attemptKey(sessionId: string, goalId: string): string {
  return `${sessionId}::${goalId}`;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore inaccessible storage
  }
  return null;
}

function readState(): GoalLedgerState {
  const storage = getStorage();
  if (!storage) return memoryFallback;
  try {
    const raw = storage.getItem(GOAL_ATTEMPT_LEDGER_STORAGE_KEY);
    if (!raw) return { attempts: {}, history: {} };
    const parsed = JSON.parse(raw) as Partial<GoalLedgerState> | null;
    if (!parsed || typeof parsed !== 'object') return { attempts: {}, history: {} };
    return {
      attempts:
        parsed.attempts && typeof parsed.attempts === 'object' && !Array.isArray(parsed.attempts)
          ? parsed.attempts
          : {},
      history:
        parsed.history && typeof parsed.history === 'object' && !Array.isArray(parsed.history)
          ? parsed.history
          : {},
    };
  } catch {
    return { attempts: {}, history: {} };
  }
}

function writeState(next: GoalLedgerState): void {
  memoryFallback = next;
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(GOAL_ATTEMPT_LEDGER_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(GOAL_ATTEMPT_LEDGER_UPDATED_EVENT));
    }
  } catch {
    // ignore non-DOM environments
  }
}

export function beginGoalDispatchAttempt(
  sessionId: string,
  goalId: string,
  turnNumber: number,
  nowMs: number = Date.now(),
): GoalDispatchAttemptRecord {
  const record: GoalDispatchAttemptRecord = {
    attemptId: `gatt_${nowMs}_${Math.random().toString(36).slice(2, 8)}`,
    sessionId,
    goalId,
    turnNumber: Math.max(1, Math.floor(turnNumber) || 1),
    phase: 'attempting',
    startedAt: nowMs,
  };
  const state = readState();
  state.attempts[attemptKey(sessionId, goalId)] = record;
  writeState(state);
  return record;
}

export function markGoalDispatchAccepted(
  sessionId: string,
  goalId: string,
  attemptId?: string,
  nowMs: number = Date.now(),
): GoalDispatchAttemptRecord | null {
  const key = attemptKey(sessionId, goalId);
  const state = readState();
  const existing = state.attempts[key];
  if (!existing) return null;
  if (attemptId && existing.attemptId !== attemptId) return null;
  const updated: GoalDispatchAttemptRecord = {
    ...existing,
    phase: 'accepted',
    acceptedAt: nowMs,
  };
  state.attempts[key] = updated;
  writeState(state);
  return updated;
}

export function finishGoalDispatchAttempt(
  sessionId: string,
  goalId: string,
  attemptId?: string,
): boolean {
  const key = attemptKey(sessionId, goalId);
  const state = readState();
  const existing = state.attempts[key];
  if (!existing) return false;
  if (attemptId && existing.attemptId !== attemptId) return false;
  delete state.attempts[key];
  writeState(state);
  return true;
}

export function classifyRestoredGoalAttempt(
  sessionId: string,
  goalId: string,
): RestoredGoalAttemptClassification {
  const state = readState();
  const existing = state.attempts[attemptKey(sessionId, goalId)];
  if (!existing) return 'ordinary';
  if (existing.phase === 'accepted') return 'settle-accepted';
  return 'manual-review';
}

export function recordGoalTurnHistoryEntry(input: {
  goalId: string;
  sessionId: string;
  turnNumber: number;
  outcome: TurnEndOutcome;
  trigger?: TurnStopTrigger;
  tokensUsed?: number;
  verdictStatus?: string | null;
  reason?: string | null;
  recordedAt?: number;
}): GoalTurnHistoryEntry {
  const recordedAt = input.recordedAt ?? Date.now();
  const entry: GoalTurnHistoryEntry = {
    id: `gth_${recordedAt}_${Math.random().toString(36).slice(2, 8)}`,
    goalId: input.goalId,
    sessionId: input.sessionId,
    turnNumber: Math.max(0, Math.floor(input.turnNumber) || 0),
    outcome: input.outcome,
    ...(input.trigger ? { trigger: input.trigger } : {}),
    tokensUsed: Math.max(0, Number(input.tokensUsed) || 0),
    ...(input.verdictStatus ? { verdictStatus: input.verdictStatus } : {}),
    ...(input.reason ? { reason: input.reason } : {}),
    recordedAt,
  };
  const state = readState();
  const existing = Array.isArray(state.history[input.goalId]) ? state.history[input.goalId] : [];
  state.history[input.goalId] = [...existing, entry].slice(-MAX_HISTORY_PER_GOAL);
  writeState(state);
  return entry;
}

export function listGoalTurnHistory(goalId: string | null | undefined): GoalTurnHistoryEntry[] {
  if (!goalId) return [];
  const state = readState();
  const items = state.history[goalId];
  return Array.isArray(items) ? [...items] : [];
}

export function clearGoalAttemptLedger(scope?: { sessionId?: string; goalId?: string }): void {
  if (!scope || (!scope.sessionId && !scope.goalId)) {
    writeState({ attempts: {}, history: {} });
    return;
  }
  const state = readState();
  if (scope.goalId) {
    delete state.history[scope.goalId];
    for (const [k, rec] of Object.entries(state.attempts)) {
      if (rec.goalId === scope.goalId) {
        delete state.attempts[k];
      }
    }
  }
  if (scope.sessionId) {
    for (const [k, rec] of Object.entries(state.attempts)) {
      if (rec.sessionId === scope.sessionId) {
        delete state.attempts[k];
      }
    }
    for (const [gid, entries] of Object.entries(state.history)) {
      if (entries.length > 0 && entries.every((e) => e.sessionId === scope.sessionId)) {
        delete state.history[gid];
      }
    }
  }
  writeState(state);
}
