import type { GoalLimits, GoalUpdatePatch, SessionGoalRecord } from './goalApi';

export const BUDGET_LOWERED_REASON = 'budget_lowered';

export interface GoalEditPlan {
  patch: Partial<GoalUpdatePatch>;
  retireActiveTurn: boolean;
  autoResume: 'budget' | 'objective' | null;
  objectiveChanged: boolean;
}

/**
 * Pure transition planner for atomic goal edits:
 * - Lowering budget below current usage immediately moves an active goal to budgetLimited and retires the running turn.
 * - Raising budget above current usage clears budgetLimited and auto-resumes.
 * - Editing the objective while paused/blocked/usageLimited resets streaks and auto-resumes.
 */
export function planGoalEditTransition(
  current: SessionGoalRecord,
  nextObjective: string,
  nextLimits: GoalLimits,
): GoalEditPlan {
  const cleanObjective = nextObjective.trim() || current.objective;
  const objectiveChanged = cleanObjective !== current.objective;
  const overBudget =
    (nextLimits.maxTurns != null && current.turnsUsed >= nextLimits.maxTurns) ||
    (nextLimits.budgetTokens != null && current.tokensUsed >= nextLimits.budgetTokens);

  const patch: Partial<GoalUpdatePatch> = {
    objective: cleanObjective,
    title: cleanObjective.slice(0, 60),
    maxTurns: nextLimits.maxTurns,
    budgetTokens: nextLimits.budgetTokens,
    noProgressLimit: nextLimits.noProgressLimit,
  };

  if (current.status === 'active' && overBudget) {
    return {
      patch: {
        ...patch,
        status: 'budgetLimited',
        lastReason: BUDGET_LOWERED_REASON,
        waitingSince: null,
        usageResetAt: null,
      },
      retireActiveTurn: true,
      autoResume: null,
      objectiveChanged,
    };
  }

  if (current.status === 'budgetLimited' && !overBudget) {
    return {
      patch: {
        ...patch,
        status: 'active',
        lastReason: null,
        noProgressStreak: 0,
        waitingSince: null,
        usageResetAt: null,
      },
      retireActiveTurn: false,
      autoResume: 'budget',
      objectiveChanged,
    };
  }

  if (
    objectiveChanged &&
    (current.status === 'paused' ||
      current.status === 'blocked' ||
      current.status === 'usageLimited')
  ) {
    return {
      patch: {
        ...patch,
        status: 'active',
        lastReason: null,
        noProgressStreak: 0,
        waitingSince: null,
        usageResetAt: null,
      },
      retireActiveTurn: false,
      autoResume: 'objective',
      objectiveChanged,
    };
  }

  return {
    patch,
    retireActiveTurn: false,
    autoResume: null,
    objectiveChanged,
  };
}

export interface GoalSessionBarrier {
  runSerialized: <T>(sessionId: string, work: () => Promise<T>) => Promise<T>;
}

/**
 * Per-session async mutex so goal edits and turn-completion writes never overwrite each other.
 */
export function createGoalSessionBarrier(): GoalSessionBarrier {
  const tails = new Map<string, Promise<void>>();

  return {
    runSerialized<T>(sessionId: string, work: () => Promise<T>): Promise<T> {
      const prev = tails.get(sessionId) ?? Promise.resolve();
      const next = prev.then(work, work);
      const marker = next.then(
        () => undefined,
        () => undefined,
      );
      tails.set(sessionId, marker);
      void marker.finally(() => {
        if (tails.get(sessionId) === marker) {
          tails.delete(sessionId);
        }
      });
      return next;
    },
  };
}
