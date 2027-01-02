import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionGoalRecord } from '../features/workspace/goalApi';
import {
  BUDGET_LOWERED_REASON,
  createGoalSessionBarrier,
  planGoalEditTransition,
} from '../features/workspace/goalEditLifecycle';
import { classifyGoalTurnError } from '../features/workspace/goalRecovery';
import {
  clearGoalInterventionListeners,
  publishGoalSessionIntervention,
  subscribeGoalSessionIntervention,
} from '../features/workspace/goalInterventionBus';

function makeGoal(overrides: Partial<SessionGoalRecord> = {}): SessionGoalRecord {
  const now = 1_700_000_000_000;
  return {
    id: 'g_p1',
    sessionId: 'sess_p1',
    title: 'Ship release',
    objective: 'Run tests and ship',
    acceptanceCriteria: null,
    status: 'active',
    progressPct: 0,
    maxTurns: 20,
    budgetTokens: 500_000,
    noProgressLimit: 3,
    turnsUsed: 5,
    tokensUsed: 120_000,
    noProgressStreak: 1,
    lastReason: null,
    waitingSince: null,
    usageResetAt: null,
    networkFirstFailedAt: null,
    networkOnlineAttempts: 0,
    checkIntervalMs: null,
    startedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('goalEditLifecycle', () => {
  it('retires active turn immediately when budget is lowered below current usage', () => {
    const plan = planGoalEditTransition(makeGoal({ turnsUsed: 5, status: 'active' }), 'Run tests and ship', {
      maxTurns: 4,
      budgetTokens: null,
      noProgressLimit: 3,
    });
    expect(plan.retireActiveTurn).toBe(true);
    expect(plan.autoResume).toBeNull();
    expect(plan.patch.status).toBe('budgetLimited');
    expect(plan.patch.lastReason).toBe(BUDGET_LOWERED_REASON);
  });

  it('auto-resumes when raising budget clears budgetLimited', () => {
    const plan = planGoalEditTransition(
      makeGoal({ status: 'budgetLimited', turnsUsed: 10, maxTurns: 10 }),
      'Run tests and ship',
      { maxTurns: 25, budgetTokens: null, noProgressLimit: 3 },
    );
    expect(plan.retireActiveTurn).toBe(false);
    expect(plan.autoResume).toBe('budget');
    expect(plan.patch.status).toBe('active');
    expect(plan.patch.noProgressStreak).toBe(0);
  });

  it('auto-resumes when editing objective on paused/blocked/usageLimited goals', () => {
    for (const status of ['paused', 'blocked', 'usageLimited'] as const) {
      const plan = planGoalEditTransition(
        makeGoal({ status }),
        'Sharpened new objective',
        { maxTurns: 20, budgetTokens: null, noProgressLimit: 3 },
      );
      expect(plan.objectiveChanged).toBe(true);
      expect(plan.autoResume).toBe('objective');
      expect(plan.patch.status).toBe('active');
    }
  });

  it('serializes concurrent session operations strictly in FIFO order', async () => {
    const barrier = createGoalSessionBarrier();
    const order: string[] = [];
    const p1 = barrier.runSerialized('sess_1', async () => {
      order.push('a-start');
      await new Promise((r) => setTimeout(r, 15));
      order.push('a-end');
    });
    const p2 = barrier.runSerialized('sess_1', async () => {
      order.push('b-start');
      order.push('b-end');
    });
    await Promise.all([p1, p2]);
    expect(order).toEqual(['a-start', 'a-end', 'b-start', 'b-end']);
  });
});

describe('precision error classification', () => {
  it('treats billing depletion and safety/policy refusals as fatal (never retries)', () => {
    expect(classifyGoalTurnError('insufficient_quota: billing limit reached').kind).toBe('fatal');
    expect(classifyGoalTurnError('Your credit balance is too low').kind).toBe('fatal');
    expect(classifyGoalTurnError('账户余额不足，请充值').kind).toBe('fatal');
    expect(classifyGoalTurnError('content_filter blocked response').kind).toBe('fatal');
    expect(classifyGoalTurnError('cyberPolicy refusal').kind).toBe('fatal');
  });

  it('recognizes Chinese rate-limit hints and parses wait duration', () => {
    expect(classifyGoalTurnError('[1308] 已达到 5 小时的使用上限').kind).toBe('usage_limit');
    expect(classifyGoalTurnError('请求过于频繁，请3分钟后重试')).toMatchObject({
      kind: 'usage_limit',
      retryAfterMs: 180_000,
    });
    expect(classifyGoalTurnError('触发限流，30秒后重试')).toMatchObject({
      kind: 'usage_limit',
      retryAfterMs: 30_000,
    });
  });
});

describe('goalInterventionBus', () => {
  beforeEach(() => {
    clearGoalInterventionListeners();
  });

  it('publishes wake events with source metadata and unsubscribes cleanly', () => {
    const seen: string[] = [];
    const unsub = subscribeGoalSessionIntervention((ev) => {
      seen.push(`${ev.sessionId}:${ev.source}`);
    });
    publishGoalSessionIntervention('sess_w1', 'queue_dispatch');
    publishGoalSessionIntervention('sess_w1', 'steer');
    unsub();
    publishGoalSessionIntervention('sess_w1', 'external_event');
    expect(seen).toEqual(['sess_w1:queue_dispatch', 'sess_w1:steer']);
  });
});
