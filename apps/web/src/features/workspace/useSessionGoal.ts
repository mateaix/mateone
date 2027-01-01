import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../lib/api';
import {
  DEFAULT_GOAL_LIMITS,
  createSessionGoal,
  deleteSessionGoal,
  fetchSessionGoal,
  updateSessionGoal,
  type GoalLimits,
  type SessionGoalRecord,
} from './goalApi';
import {
  buildGoalSystemDirective,
  buildGoalUserPrompt,
  evaluateGoalTurnOutcome,
  exceedsGoalBudget,
  parseGoalVerdict,
} from './goalProtocol';
import { DEFAULT_WAITING_RECHECK_MS, NETWORK_OUTAGE_REASON } from './goalRecovery';
import type { SessionView } from './workspaceTypes';

const CONTINUATION_DEBOUNCE_MS = 350;

export interface GoalTurnFinishPayload {
  sessionId: string | null;
  origin: 'goal' | 'user';
  assistantText: string;
  sawToolUse: boolean;
  tokensThisTurn: number;
  errored: boolean;
  errorMessage?: string;
  aborted?: boolean;
}

export interface UseSessionGoalParams {
  selectedId: string | null;
  activeHarness: string;
  workspaceRoot: string;
  streaming?: boolean;
  onEnsureSessionSelected: (sessionId: string, created?: SessionView) => void;
  onDispatchGoalTurn: (prompt: string, sessionId: string, systemDirective: string) => void;
}

export function useSessionGoal({
  selectedId,
  activeHarness,
  workspaceRoot,
  streaming = false,
  onEnsureSessionSelected,
  onDispatchGoalTurn,
}: UseSessionGoalParams) {
  const [goal, setGoal] = useState<SessionGoalRecord | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<'create' | 'edit'>('create');
  const [dialogInitialObjective, setDialogInitialObjective] = useState('');
  const [hasScheduledTimer, setHasScheduledTimer] = useState(false);

  const goalRef = useRef<SessionGoalRecord | null>(null);
  goalRef.current = goal;
  const selectedIdRef = useRef<string | null>(selectedId);
  selectedIdRef.current = selectedId;
  const loadSeqRef = useRef(0);
  const continuationTimerRef = useRef<number | null>(null);
  const recoveryTimerRef = useRef<number | null>(null);
  const waitingTimerRef = useRef<number | null>(null);
  const dispatchRef = useRef(onDispatchGoalTurn);
  dispatchRef.current = onDispatchGoalTurn;
  const streamingRef = useRef(streaming);
  streamingRef.current = streaming;
  const bootResumedGoalIdsRef = useRef<Set<string>>(new Set());

  const cancelContinuationTimer = useCallback(() => {
    if (continuationTimerRef.current != null) {
      window.clearTimeout(continuationTimerRef.current);
      continuationTimerRef.current = null;
      setHasScheduledTimer(false);
    }
  }, []);

  const cancelAllTimers = useCallback(() => {
    cancelContinuationTimer();
    if (recoveryTimerRef.current != null) {
      window.clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = null;
    }
    if (waitingTimerRef.current != null) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
  }, [cancelContinuationTimer]);

  useEffect(() => {
    return () => {
      cancelAllTimers();
    };
  }, [cancelAllTimers]);

  // Auto-recovery timer for usageLimited (rate limit / overload / network outage)
  useEffect(() => {
    if (recoveryTimerRef.current != null) {
      window.clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = null;
    }
    if (!goal || goal.status !== 'usageLimited' || !goal.sessionId) return;
    const targetId = goal.id;
    const targetSid = goal.sessionId;
    const delayMs =
      goal.usageResetAt != null
        ? Math.max(1_000, Math.min(6 * 60 * 60 * 1000, goal.usageResetAt - Date.now()))
        : 60_000;

    const triggerRecovery = () => {
      const current = goalRef.current;
      if (!current || current.id !== targetId || current.status !== 'usageLimited') return;
      if (selectedIdRef.current !== targetSid) return;
      void updateSessionGoal(current.id, {
        status: 'active',
        usageResetAt: null,
        waitingSince: null,
      })
        .then((updated) => {
          if (goalRef.current?.id !== updated.id) return;
          loadSeqRef.current += 1;
          goalRef.current = updated;
          setGoal(updated);
          const userPrompt = buildGoalUserPrompt('continue', updated.objective, {
            turnNumber: updated.turnsUsed + 1,
            lastReason: updated.lastReason,
          });
          const sysDirective = buildGoalSystemDirective('continue', updated.objective, {
            lastReason: updated.lastReason,
          });
          dispatchRef.current(userPrompt, targetSid, sysDirective);
        })
        .catch(() => {
          // keep usageLimited state for manual resume or next online event
        });
    };

    recoveryTimerRef.current = window.setTimeout(() => {
      recoveryTimerRef.current = null;
      triggerRecovery();
    }, delayMs);

    const onOnline =
      goal.lastReason === NETWORK_OUTAGE_REASON
        ? () => {
            if (recoveryTimerRef.current != null) {
              window.clearTimeout(recoveryTimerRef.current);
            }
            recoveryTimerRef.current = window.setTimeout(() => {
              recoveryTimerRef.current = null;
              triggerRecovery();
            }, 1_500);
          }
        : null;
    if (onOnline) {
      window.addEventListener('online', onOnline);
    }

    return () => {
      if (recoveryTimerRef.current != null) {
        window.clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = null;
      }
      if (onOnline) {
        window.removeEventListener('online', onOnline);
      }
    };
  }, [goal?.id, goal?.status, goal?.usageResetAt, goal?.lastReason, goal?.sessionId]);

  // 30-minute safety-net recheck timer for goals parked in active + waiting
  useEffect(() => {
    if (waitingTimerRef.current != null) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
    if (!goal || goal.status !== 'active' || goal.waitingSince == null || !goal.sessionId) return;
    const targetId = goal.id;
    const targetSid = goal.sessionId;
    const elapsedWaiting = Math.max(0, Date.now() - goal.waitingSince);
    const delayMs = Math.max(1_000, DEFAULT_WAITING_RECHECK_MS - elapsedWaiting);

    waitingTimerRef.current = window.setTimeout(() => {
      waitingTimerRef.current = null;
      const current = goalRef.current;
      if (!current || current.id !== targetId) return;
      if (current.status !== 'active' || current.waitingSince == null) return;
      if (selectedIdRef.current !== targetSid) return;
      void updateSessionGoal(current.id, { waitingSince: null })
        .then((updated) => {
          if (goalRef.current?.id !== updated.id) return;
          loadSeqRef.current += 1;
          goalRef.current = updated;
          setGoal(updated);
          const userPrompt = buildGoalUserPrompt('continue', updated.objective, {
            turnNumber: updated.turnsUsed + 1,
            lastReason: 'Periodic safety-net check after waiting period',
          });
          const sysDirective = buildGoalSystemDirective('continue', updated.objective, {
            lastReason: 'Periodic safety-net check after waiting period',
          });
          dispatchRef.current(userPrompt, targetSid, sysDirective);
        })
        .catch(() => {
          // ignore
        });
    }, delayMs);

    return () => {
      if (waitingTimerRef.current != null) {
        window.clearTimeout(waitingTimerRef.current);
        waitingTimerRef.current = null;
      }
    };
  }, [goal?.id, goal?.status, goal?.waitingSince, goal?.sessionId]);

  // Load session-bound goal whenever selectedId changes
  useEffect(() => {
    cancelAllTimers();
    const seq = ++loadSeqRef.current;
    if (!selectedId) {
      setGoal(null);
      return;
    }
    if (goalRef.current?.sessionId === selectedId) {
      return;
    }
    void fetchSessionGoal(selectedId)
      .then((found) => {
        if (loadSeqRef.current !== seq) return;
        setGoal(found);
        if (
          found &&
          found.status === 'active' &&
          found.waitingSince == null &&
          (found.maxTurns == null || found.turnsUsed < found.maxTurns) &&
          !streamingRef.current &&
          !bootResumedGoalIdsRef.current.has(found.id)
        ) {
          bootResumedGoalIdsRef.current.add(found.id);
          scheduleContinuation(found, 1500);
        }
      })
      .catch(() => {
        if (loadSeqRef.current !== seq) return;
        setGoal(null);
      });
  }, [selectedId, cancelAllTimers]);

  const openCreateDialog = useCallback((initialObjective = '') => {
    setDialogMode('create');
    setDialogInitialObjective(initialObjective);
    setDialogOpen(true);
  }, []);

  const openEditDialog = useCallback(() => {
    if (!goalRef.current) return;
    setDialogMode('edit');
    setDialogInitialObjective(goalRef.current.objective);
    setDialogOpen(true);
  }, []);

  const scheduleContinuation = useCallback(
    (targetGoal: SessionGoalRecord, delayMs = CONTINUATION_DEBOUNCE_MS) => {
      cancelContinuationTimer();
      const targetSid = targetGoal.sessionId;
      if (!targetSid) return;
      setHasScheduledTimer(true);
      continuationTimerRef.current = window.setTimeout(() => {
        continuationTimerRef.current = null;
        setHasScheduledTimer(false);
        const current = goalRef.current;
        if (!current || current.id !== targetGoal.id) return;
        if (current.status !== 'active' || current.waitingSince != null) return;
        if (selectedIdRef.current !== targetSid) return;
        const userPrompt = buildGoalUserPrompt('continue', current.objective, {
          turnNumber: current.turnsUsed + 1,
          lastReason: current.lastReason,
        });
        const sysDirective = buildGoalSystemDirective('continue', current.objective, {
          lastReason: current.lastReason,
        });
        dispatchRef.current(userPrompt, targetSid, sysDirective);
      }, delayMs);
    },
    [cancelContinuationTimer],
  );

  const startGoal = useCallback(
    async (objective: string, limits: GoalLimits = DEFAULT_GOAL_LIMITS) => {
      const cleanObjective = objective.trim();
      if (!cleanObjective) return;
      cancelContinuationTimer();

      let targetSessionId = selectedIdRef.current;
      if (!targetSessionId) {
        const created = await apiRequest<SessionView>('/api/v1/sessions', {
          method: 'POST',
          body: JSON.stringify({
            title: cleanObjective.slice(0, 48),
            harnessKind: activeHarness,
            workingDir: workspaceRoot || '.',
            imInboxBound: false,
          }),
        });
        targetSessionId = created.session.id;
        selectedIdRef.current = targetSessionId;
        onEnsureSessionSelected(targetSessionId, created);
      }

      const createdGoal = await createSessionGoal({
        sessionId: targetSessionId,
        objective: cleanObjective,
        limits,
      });
      loadSeqRef.current += 1;
      goalRef.current = createdGoal;
      setGoal(createdGoal);

      const userPrompt = buildGoalUserPrompt('first', cleanObjective);
      const sysDirective = buildGoalSystemDirective('first', cleanObjective, {
        maxTurns: createdGoal.maxTurns,
        clarify: true,
      });
      dispatchRef.current(userPrompt, targetSessionId, sysDirective);
    },
    [activeHarness, workspaceRoot, onEnsureSessionSelected, cancelContinuationTimer],
  );

  const updateGoal = useCallback(
    async (objective: string, limits: GoalLimits) => {
      const current = goalRef.current;
      if (!current) return;
      const nextLimits = {
        maxTurns: limits.maxTurns,
        budgetTokens: limits.budgetTokens,
        noProgressLimit: limits.noProgressLimit,
      };
      const clearedBudget =
        current.status === 'budgetLimited' &&
        !exceedsGoalBudget({
          turnsUsed: current.turnsUsed,
          tokensUsed: current.tokensUsed,
          maxTurns: nextLimits.maxTurns,
          budgetTokens: nextLimits.budgetTokens,
        });
      const updated = await updateSessionGoal(current.id, {
        objective: objective.trim(),
        title: objective.trim().slice(0, 60),
        ...nextLimits,
        ...(clearedBudget ? { status: 'paused', lastReason: null } : {}),
      });
      loadSeqRef.current += 1;
      goalRef.current = updated;
      setGoal(updated);
    },
    [],
  );

  const pauseGoal = useCallback(async () => {
    cancelAllTimers();
    const current = goalRef.current;
    if (!current || (current.status !== 'active' && current.status !== 'usageLimited')) return;
    try {
      const updated = await updateSessionGoal(current.id, {
        status: 'paused',
        waitingSince: null,
        usageResetAt: null,
      });
      loadSeqRef.current += 1;
      goalRef.current = updated;
      setGoal(updated);
    } catch {
      // keep previous state on network error
    }
  }, [cancelAllTimers]);

  const resumeGoal = useCallback(async () => {
    cancelAllTimers();
    const current = goalRef.current;
    if (!current) return;
    const targetSid = current.sessionId;
    if (!targetSid) return;
    if (current.status === 'complete') return;
    if (current.status === 'budgetLimited' && exceedsGoalBudget(current)) {
      openEditDialog();
      return;
    }
    try {
      const updated = await updateSessionGoal(current.id, {
        status: 'active',
        noProgressStreak: 0,
        waitingSince: null,
        usageResetAt: null,
        networkFirstFailedAt: null,
        networkOnlineAttempts: 0,
      });
      loadSeqRef.current += 1;
      goalRef.current = updated;
      setGoal(updated);
      const userPrompt = buildGoalUserPrompt('continue', updated.objective, {
        turnNumber: updated.turnsUsed + 1,
        lastReason: updated.lastReason,
      });
      const sysDirective = buildGoalSystemDirective('continue', updated.objective, {
        lastReason: updated.lastReason,
      });
      dispatchRef.current(userPrompt, targetSid, sysDirective);
    } catch {
      // ignore
    }
  }, [cancelAllTimers, openEditDialog]);

  const clearGoal = useCallback(async () => {
    cancelAllTimers();
    const current = goalRef.current;
    if (!current) return;
    loadSeqRef.current += 1;
    goalRef.current = null;
    setGoal(null);
    try {
      await deleteSessionGoal(current.id);
    } catch {
      // keep cleared locally
    }
  }, [cancelAllTimers]);

  const onUserStop = useCallback(() => {
    cancelAllTimers();
    const current = goalRef.current;
    if (current && (current.status === 'active' || current.status === 'usageLimited')) {
      void pauseGoal();
    }
  }, [cancelAllTimers, pauseGoal]);

  const onTurnFinished = useCallback(
    async (payload: GoalTurnFinishPayload) => {
      if (!payload.sessionId) return;
      let targetGoal =
        goalRef.current?.sessionId === payload.sessionId ? goalRef.current : null;

      // If the user switched sessions while a goal turn ran, still persist its verdict to the right session
      if (!targetGoal) {
        if (payload.origin !== 'goal') return;
        targetGoal = await fetchSessionGoal(payload.sessionId).catch(() => null);
      }
      if (!targetGoal) return;

      const isWaiting = targetGoal.status === 'active' && targetGoal.waitingSince != null;
      const isBlocked = targetGoal.status === 'blocked';
      if (payload.origin === 'goal' && targetGoal.status !== 'active') return;
      if (payload.origin === 'user' && !isWaiting && !isBlocked) return;

      const verdict = parseGoalVerdict(payload.assistantText);
      const decision = evaluateGoalTurnOutcome(targetGoal, {
        origin: payload.origin,
        sawToolUse: payload.sawToolUse,
        tokensThisTurn: payload.tokensThisTurn,
        verdict,
        errored: payload.errored,
        errorMessage: payload.errorMessage,
        aborted: payload.aborted,
        nowMs: Date.now(),
      });

      try {
        const updated = await updateSessionGoal(targetGoal.id, decision.patch);
        const stillViewing = selectedIdRef.current === updated.sessionId;
        if (stillViewing) {
          loadSeqRef.current += 1;
          goalRef.current = updated;
          setGoal(updated);
        }
        if (decision.shouldContinue && updated.status === 'active' && stillViewing) {
          scheduleContinuation(updated);
        }
      } catch {
        // tolerate transient persistence failure without spinning blindly
      }
    },
    [scheduleContinuation],
  );

  return {
    goal,
    hasScheduledTimer,
    dialogOpen,
    dialogMode,
    dialogInitialObjective,
    setDialogOpen,
    openCreateDialog,
    openEditDialog,
    startGoal,
    updateGoal,
    pauseGoal,
    resumeGoal,
    clearGoal,
    onUserStop,
    onTurnFinished,
    cancelContinuationTimer,
  };
}
