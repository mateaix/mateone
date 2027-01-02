import type { SessionGoalRecord } from './goalApi';
import {
  createSleepGate,
  scheduleDeadline,
  type SleepGate,
} from './goalDeadlineScheduler';
import { DEFAULT_WAITING_RECHECK_MS, NETWORK_OUTAGE_REASON } from './goalRecovery';

export const GOAL_RUNTIME_CHANGED_EVENT = 'mateone:goal-runtime-changed';

interface SessionGoalTimers {
  continuation?: () => void;
  recovery?: () => void;
  waiting?: () => void;
  onlineCleanup?: () => void;
}

const goalsBySession = new Map<string, SessionGoalRecord>();
const timersBySession = new Map<string, SessionGoalTimers>();
const scheduledContinuationSessions = new Set<string>();
let sharedSleepGate: SleepGate | null = null;

function emitRuntimeChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(GOAL_RUNTIME_CHANGED_EVENT));
  }
}

function getTimerBucket(sessionId: string): SessionGoalTimers {
  let bucket = timersBySession.get(sessionId);
  if (!bucket) {
    bucket = {};
    timersBySession.set(sessionId, bucket);
  }
  return bucket;
}

export function getGoalSleepGate(): SleepGate {
  if (!sharedSleepGate) {
    sharedSleepGate = createSleepGate();
  }
  return sharedSleepGate;
}

export function getTrackedSessionGoals(): Record<string, SessionGoalRecord> {
  const out: Record<string, SessionGoalRecord> = {};
  for (const [sid, g] of goalsBySession.entries()) {
    out[sid] = g;
  }
  return out;
}

export function getTrackedGoalForSession(
  sessionId: string | null | undefined,
): SessionGoalRecord | null {
  if (!sessionId) return null;
  return goalsBySession.get(sessionId) ?? null;
}

export function upsertTrackedGoal(goal: SessionGoalRecord): void {
  if (!goal.sessionId) return;
  goalsBySession.set(goal.sessionId, goal);
  emitRuntimeChanged();
}

export function removeTrackedGoal(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  cancelGoalTimersForSession(sessionId, 'all');
  if (goalsBySession.delete(sessionId)) {
    emitRuntimeChanged();
  }
}

export function hasScheduledGoalContinuation(sessionId: string | null | undefined): boolean {
  if (!sessionId) return false;
  return scheduledContinuationSessions.has(sessionId);
}

export function cancelGoalTimersForSession(
  sessionId: string | null | undefined,
  kind: 'all' | 'continuation' | 'recovery' | 'waiting' = 'all',
): void {
  if (!sessionId) return;
  const bucket = timersBySession.get(sessionId);
  if (!bucket) return;

  let changed = false;
  if (kind === 'all' || kind === 'continuation') {
    if (bucket.continuation) {
      bucket.continuation();
      bucket.continuation = undefined;
    }
    if (scheduledContinuationSessions.delete(sessionId)) {
      changed = true;
    }
  }
  if (kind === 'all' || kind === 'recovery') {
    if (bucket.recovery) {
      bucket.recovery();
      bucket.recovery = undefined;
    }
    if (bucket.onlineCleanup) {
      bucket.onlineCleanup();
      bucket.onlineCleanup = undefined;
    }
  }
  if (kind === 'all' || kind === 'waiting') {
    if (bucket.waiting) {
      bucket.waiting();
      bucket.waiting = undefined;
    }
  }
  if (!bucket.continuation && !bucket.recovery && !bucket.waiting && !bucket.onlineCleanup) {
    timersBySession.delete(sessionId);
  }
  if (changed) {
    emitRuntimeChanged();
  }
}

export function scheduleSessionGoalContinuation(
  sessionId: string,
  goalId: string,
  delayMs: number,
  run: () => Promise<void> | void,
): void {
  cancelGoalTimersForSession(sessionId, 'continuation');
  const bucket = getTimerBucket(sessionId);
  scheduledContinuationSessions.add(sessionId);
  emitRuntimeChanged();

  const deadlineMs = Date.now() + Math.max(0, delayMs);
  bucket.continuation = scheduleDeadline(deadlineMs, () => {
    bucket.continuation = undefined;
    scheduledContinuationSessions.delete(sessionId);
    emitRuntimeChanged();

    void getGoalSleepGate()
      .waitUntilAwake()
      .then((awake) => {
        if (!awake) return;
        const current = goalsBySession.get(sessionId);
        if (!current || current.id !== goalId) return;
        if (current.status !== 'active' || current.waitingSince != null) return;
        void run();
      });
  });
}

export function scheduleSessionGoalRecovery(
  sessionId: string,
  goal: SessionGoalRecord,
  run: () => Promise<void> | void,
): void {
  cancelGoalTimersForSession(sessionId, 'recovery');
  if (goal.status !== 'usageLimited') return;

  const bucket = getTimerBucket(sessionId);
  const rawDelay =
    goal.usageResetAt != null
      ? Math.max(1_000, Math.min(6 * 60 * 60 * 1000, goal.usageResetAt - Date.now()))
      : 60_000;
  const deadlineMs = Date.now() + rawDelay;
  const targetGoalId = goal.id;

  const fire = () => {
    cancelGoalTimersForSession(sessionId, 'recovery');
    void getGoalSleepGate()
      .waitUntilAwake()
      .then((awake) => {
        if (!awake) return;
        const current = goalsBySession.get(sessionId);
        if (!current || current.id !== targetGoalId || current.status !== 'usageLimited') return;
        void run();
      });
  };

  bucket.recovery = scheduleDeadline(deadlineMs, fire);

  if (goal.lastReason === NETWORK_OUTAGE_REASON && typeof window !== 'undefined') {
    const onOnline = () => {
      cancelGoalTimersForSession(sessionId, 'recovery');
      const nextBucket = getTimerBucket(sessionId);
      nextBucket.recovery = scheduleDeadline(Date.now() + 1_500, fire);
    };
    window.addEventListener('online', onOnline);
    bucket.onlineCleanup = () => window.removeEventListener('online', onOnline);
  }
}

export function scheduleSessionGoalWaitingRecheck(
  sessionId: string,
  goal: SessionGoalRecord,
  run: () => Promise<void> | void,
): void {
  cancelGoalTimersForSession(sessionId, 'waiting');
  if (goal.status !== 'active' || goal.waitingSince == null) return;

  const bucket = getTimerBucket(sessionId);
  const elapsedWaiting = Math.max(0, Date.now() - goal.waitingSince);
  const delayMs = Math.max(1_000, DEFAULT_WAITING_RECHECK_MS - elapsedWaiting);
  const targetGoalId = goal.id;

  bucket.waiting = scheduleDeadline(Date.now() + delayMs, () => {
    bucket.waiting = undefined;
    void getGoalSleepGate()
      .waitUntilAwake()
      .then((awake) => {
        if (!awake) return;
        const current = goalsBySession.get(sessionId);
        if (
          !current ||
          current.id !== targetGoalId ||
          current.status !== 'active' ||
          current.waitingSince == null
        ) {
          return;
        }
        void run();
      });
  });
}

export function resetGoalRuntimeManager(): void {
  for (const sid of [...timersBySession.keys()]) {
    cancelGoalTimersForSession(sid, 'all');
  }
  goalsBySession.clear();
  scheduledContinuationSessions.clear();
  sharedSleepGate?.dispose();
  sharedSleepGate = null;
  emitRuntimeChanged();
}
