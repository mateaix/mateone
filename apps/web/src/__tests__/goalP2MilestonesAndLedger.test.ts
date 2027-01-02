import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearGoalMilestones,
  dismissGoalMilestone,
  listGoalMilestones,
  recordGoalMilestone,
} from '../features/workspace/goalMilestoneStore';
import {
  beginGoalDispatchAttempt,
  classifyRestoredGoalAttempt,
  clearGoalAttemptLedger,
  finishGoalDispatchAttempt,
  listGoalTurnHistory,
  markGoalDispatchAccepted,
  recordGoalTurnHistoryEntry,
} from '../features/workspace/goalAttemptLedger';

describe('Goal P2 milestone store', () => {
  beforeEach(() => {
    clearGoalMilestones();
  });

  it('records, filters dismissed, and clears milestones per session', () => {
    const m1 = recordGoalMilestone({
      sessionId: 'sess_1',
      goalId: 'goal_1',
      kind: 'started',
      objective: 'Ship P2',
      turnsUsed: 0,
      tokensUsed: 0,
      timestamp: 1000,
    });
    recordGoalMilestone({
      sessionId: 'sess_1',
      goalId: 'goal_1',
      kind: 'complete',
      objective: 'Ship P2',
      reason: 'All tests passed',
      turnsUsed: 3,
      tokensUsed: 4200,
      timestamp: 2000,
    });
    recordGoalMilestone({
      sessionId: 'sess_2',
      goalId: 'goal_2',
      kind: 'blocked',
      objective: 'Other task',
      turnsUsed: 1,
      tokensUsed: 500,
      timestamp: 3000,
    });

    expect(listGoalMilestones('sess_1')).toHaveLength(2);
    expect(listGoalMilestones('sess_2')).toHaveLength(1);

    expect(dismissGoalMilestone('sess_1', m1.id)).toBe(true);
    expect(dismissGoalMilestone('sess_1', m1.id)).toBe(false);
    expect(listGoalMilestones('sess_1')).toHaveLength(1);
    expect(listGoalMilestones('sess_1')[0]?.kind).toBe('complete');
    expect(listGoalMilestones('sess_1', { includeDismissed: true })).toHaveLength(2);

    clearGoalMilestones('sess_1');
    expect(listGoalMilestones('sess_1')).toHaveLength(0);
    expect(listGoalMilestones('sess_2')).toHaveLength(1);
  });

  it('caps stored milestones at 30 per session', () => {
    for (let i = 0; i < 40; i++) {
      recordGoalMilestone({
        sessionId: 'sess_cap',
        goalId: 'goal_cap',
        kind: 'objective_updated',
        objective: `obj-${i}`,
        timestamp: 1000 + i,
      });
    }
    const items = listGoalMilestones('sess_cap');
    expect(items).toHaveLength(30);
    expect(items[0]?.objective).toBe('obj-10');
    expect(items[29]?.objective).toBe('obj-39');
  });
});

describe('Goal P2 two-phase dispatch ledger and turn-end history', () => {
  beforeEach(() => {
    clearGoalAttemptLedger();
  });

  it('classifies attempting as manual-review, accepted as settle-accepted, and cleared as ordinary', () => {
    expect(classifyRestoredGoalAttempt('sess_a', 'goal_a')).toBe('ordinary');

    const att = beginGoalDispatchAttempt('sess_a', 'goal_a', 2, 1000);
    expect(att.phase).toBe('attempting');
    expect(classifyRestoredGoalAttempt('sess_a', 'goal_a')).toBe('manual-review');

    // Wrong attemptId cannot mutate or finish
    expect(markGoalDispatchAccepted('sess_a', 'goal_a', 'wrong_id', 1100)).toBeNull();
    expect(finishGoalDispatchAttempt('sess_a', 'goal_a', 'wrong_id')).toBe(false);
    expect(classifyRestoredGoalAttempt('sess_a', 'goal_a')).toBe('manual-review');

    const accepted = markGoalDispatchAccepted('sess_a', 'goal_a', att.attemptId, 1200);
    expect(accepted?.phase).toBe('accepted');
    expect(accepted?.acceptedAt).toBe(1200);
    expect(classifyRestoredGoalAttempt('sess_a', 'goal_a')).toBe('settle-accepted');

    expect(finishGoalDispatchAttempt('sess_a', 'goal_a', att.attemptId)).toBe(true);
    expect(classifyRestoredGoalAttempt('sess_a', 'goal_a')).toBe('ordinary');
  });

  it('records and caps per-goal turn-end history at 50 entries', () => {
    for (let i = 1; i <= 55; i++) {
      recordGoalTurnHistoryEntry({
        goalId: 'goal_h',
        sessionId: 'sess_h',
        turnNumber: i,
        outcome: i % 5 === 0 ? 'stopped' : 'completed',
        trigger: i % 5 === 0 ? 'escape' : undefined,
        tokensUsed: i * 100,
        verdictStatus: i === 55 ? 'complete' : 'continue',
        recordedAt: 5000 + i,
      });
    }
    const entries = listGoalTurnHistory('goal_h');
    expect(entries).toHaveLength(50);
    expect(entries[0]?.turnNumber).toBe(6);
    expect(entries[49]?.turnNumber).toBe(55);
    expect(entries[49]?.verdictStatus).toBe('complete');
    expect(entries.find((e) => e.turnNumber === 10)?.trigger).toBe('escape');

    clearGoalAttemptLedger({ goalId: 'goal_h' });
    expect(listGoalTurnHistory('goal_h')).toHaveLength(0);
  });
});
