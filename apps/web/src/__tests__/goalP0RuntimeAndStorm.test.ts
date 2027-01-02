import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSleepGate,
  scheduleDeadline,
} from '../features/workspace/goalDeadlineScheduler';
import {
  COMPACTION_STORM_REASON,
  CompactionStormTracker,
  clearAllCompactionStormTrackers,
} from '../features/workspace/compactionStormGuard';
import {
  cancelGoalTimersForSession,
  getTrackedGoalForSession,
  hasScheduledGoalContinuation,
  resetGoalRuntimeManager,
  scheduleSessionGoalContinuation,
  upsertTrackedGoal,
} from '../features/workspace/goalRuntimeManager';
import type { SessionGoalRecord } from '../features/workspace/goalApi';

function makeGoal(sessionId: string, id = `g_${sessionId}`): SessionGoalRecord {
  const now = Date.now();
  return {
    id,
    sessionId,
    title: 'Long task',
    objective: 'Run full pipeline',
    acceptanceCriteria: null,
    status: 'active',
    progressPct: 0,
    maxTurns: 20,
    budgetTokens: null,
    noProgressLimit: 3,
    turnsUsed: 0,
    tokensUsed: 0,
    noProgressStreak: 0,
    lastReason: null,
    waitingSince: null,
    usageResetAt: null,
    networkFirstFailedAt: null,
    networkOnlineAttempts: 0,
    checkIntervalMs: null,
    startedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

describe('goalDeadlineScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('chains clamped timer slices until wall-clock deadline is reached', () => {
    let now = 1000;
    const fired = vi.fn();
    const cancel = scheduleDeadline(151_000, fired, {
      maxSliceMs: 60_000,
      now: () => now,
    });

    now += 60_000;
    vi.advanceTimersByTime(60_000);
    expect(fired).not.toHaveBeenCalled();

    now += 60_000;
    vi.advanceTimersByTime(60_000);
    expect(fired).not.toHaveBeenCalled();

    now += 30_000;
    vi.advanceTimersByTime(30_000);
    expect(fired).toHaveBeenCalledTimes(1);
    cancel();
  });

  it('detects sleep wall-clock jumps and holds briefly until grace window passes', async () => {
    let now = 10_000;
    const gate = createSleepGate({ graceMs: 4_000, jumpThresholdMs: 15_000, pollMs: 5_000, now: () => now });
    expect(gate.isHeld(now)).toBe(false);
    expect(gate.notifyWallJump(now, now + 5_000)).toBe(false);
    expect(gate.notifyWallJump(now, now + 30_000)).toBe(true);
    now += 30_000;
    expect(gate.isHeld(now)).toBe(true);

    let woke = false;
    const waiting = gate.waitUntilAwake().then((ok) => {
      woke = ok;
    });
    expect(woke).toBe(false);

    now += 4_001;
    await vi.advanceTimersByTimeAsync(4_001);
    await waiting;
    expect(woke).toBe(true);
    gate.dispose();
  });
});

describe('CompactionStormTracker', () => {
  afterEach(() => {
    clearAllCompactionStormTrackers();
  });

  it('preserves progress across consecutive compactions and avoids false storm alerts', () => {
    const tracker = new CompactionStormTracker(2);
    tracker.recordToolWork('shell:npm test');
    tracker.recordOutputTokens(120);
    tracker.onCompactionStarted(100_000);
    // Second consecutive compaction before post-window reports
    tracker.recordOutputTokens(100);
    tracker.onCompactionStarted(98_000);
    const res = tracker.onCompactionFinished(97_000);
    expect(res.hadProgress).toBe(true);
    expect(res.isStorm).toBe(false);
    expect(res.consecutiveStalled).toBe(0);
  });

  it('circuit-breaks after repeated stalled compactions with no new work or reclaim', () => {
    const tracker = new CompactionStormTracker(3);
    tracker.onCompactionStarted(100_000);
    expect(tracker.onCompactionFinished(99_000).isStorm).toBe(false);
    tracker.onCompactionStarted(99_000);
    expect(tracker.onCompactionFinished(98_000).isStorm).toBe(false);
    tracker.onCompactionStarted(98_000);
    const third = tracker.onCompactionFinished(97_500);
    expect(third.isStorm).toBe(true);
    expect(third.reason).toBe(COMPACTION_STORM_REASON);
  });
});

describe('goalRuntimeManager multi-session scheduling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetGoalRuntimeManager();
  });
  afterEach(() => {
    resetGoalRuntimeManager();
    vi.useRealTimers();
  });

  it('runs multiple session goal continuations independently without cross-cancel', async () => {
    const ga = makeGoal('sess_a');
    const gb = makeGoal('sess_b');
    upsertTrackedGoal(ga);
    upsertTrackedGoal(gb);

    const runA = vi.fn();
    const runB = vi.fn();
    scheduleSessionGoalContinuation('sess_a', ga.id, 300, runA);
    scheduleSessionGoalContinuation('sess_b', gb.id, 500, runB);

    expect(hasScheduledGoalContinuation('sess_a')).toBe(true);
    expect(hasScheduledGoalContinuation('sess_b')).toBe(true);
    expect(getTrackedGoalForSession('sess_a')?.id).toBe('g_sess_a');

    cancelGoalTimersForSession('sess_a', 'continuation');
    expect(hasScheduledGoalContinuation('sess_a')).toBe(false);
    expect(hasScheduledGoalContinuation('sess_b')).toBe(true);

    await vi.advanceTimersByTimeAsync(600);
    expect(runA).not.toHaveBeenCalled();
    expect(runB).toHaveBeenCalledTimes(1);
  });
});
