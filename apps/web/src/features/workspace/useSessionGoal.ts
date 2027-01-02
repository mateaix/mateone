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
import { COMPACTION_STORM_REASON } from './compactionStormGuard';
import { redactGoalSecretText } from './goalRecovery';
import {
  createGoalSessionBarrier,
  planGoalEditTransition,
} from './goalEditLifecycle';
import { subscribeGoalSessionIntervention } from './goalInterventionBus';
import {
  GOAL_RUNTIME_CHANGED_EVENT,
  cancelGoalTimersForSession,
  getTrackedGoalForSession,
  hasScheduledGoalContinuation,
  removeTrackedGoal,
  scheduleSessionGoalContinuation,
  scheduleSessionGoalRecovery,
  scheduleSessionGoalWaitingRecheck,
  upsertTrackedGoal,
} from './goalRuntimeManager';
import { recordGoalMilestone } from './goalMilestoneStore';
import {
  beginGoalDispatchAttempt,
  classifyRestoredGoalAttempt,
  finishGoalDispatchAttempt,
  markGoalDispatchAccepted,
  recordGoalTurnHistoryEntry,
} from './goalAttemptLedger';
import type { TurnEndOutcome, TurnStopTrigger } from './turnEndClassifier';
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
  turnEndOutcome?: TurnEndOutcome;
  turnEndTrigger?: TurnStopTrigger;
}

export interface UseSessionGoalParams {
  selectedId: string | null;
  activeHarness: string;
  workspaceRoot: string;
  streaming?: boolean;
  onEnsureSessionSelected: (sessionId: string, created?: SessionView) => void;
  onDispatchGoalTurn: (prompt: string, sessionId: string, systemDirective: string) => void;
  onStopSessionStream?: (sessionId: string) => void;
}

export function useSessionGoal({
  selectedId,
  activeHarness,
  workspaceRoot,
  streaming = false,
  onEnsureSessionSelected,
  onDispatchGoalTurn,
  onStopSessionStream,
}: UseSessionGoalParams) {
  const [goal, setGoal] = useState<SessionGoalRecord | null>(() =>
    getTrackedGoalForSession(selectedId),
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<'create' | 'edit'>('create');
  const [dialogInitialObjective, setDialogInitialObjective] = useState('');
  const [hasScheduledTimer, setHasScheduledTimer] = useState(() =>
    hasScheduledGoalContinuation(selectedId),
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'pause' | 'resume' | 'clear' | null>(null);
  const clearSyncError = useCallback(() => setSyncError(null), []);
  const noteSyncError = useCallback((err: unknown) => {
    const raw = err instanceof Error ? err.message : String(err || 'Sync failed');
    setSyncError(redactGoalSecretText(raw).slice(0, 180));
  }, []);

  const goalRef = useRef<SessionGoalRecord | null>(goal);
  goalRef.current = goal;
  const selectedIdRef = useRef<string | null>(selectedId);
  selectedIdRef.current = selectedId;
  const loadSeqRef = useRef(0);
  const dispatchRef = useRef(onDispatchGoalTurn);
  dispatchRef.current = onDispatchGoalTurn;
  const stopStreamRef = useRef(onStopSessionStream);
  stopStreamRef.current = onStopSessionStream;
  const barrierRef = useRef(createGoalSessionBarrier());
  const streamingRef = useRef(streaming);
  streamingRef.current = streaming;
  const bootResumedGoalIdsRef = useRef<Set<string>>(new Set());

  const cancelContinuationTimer = useCallback(() => {
    const sid = goalRef.current?.sessionId ?? selectedIdRef.current;
    cancelGoalTimersForSession(sid, 'continuation');
    setHasScheduledTimer(false);
  }, []);

  const syncFromRuntime = useCallback((sid: string | null) => {
    if (!sid) {
      goalRef.current = null;
      setGoal(null);
      setHasScheduledTimer(false);
      return;
    }
    const tracked = getTrackedGoalForSession(sid);
    if (tracked) {
      goalRef.current = tracked;
      setGoal(tracked);
    }
    setHasScheduledTimer(hasScheduledGoalContinuation(sid));
  }, []);

  // Stay reactive to background multi-session goal runtime updates
  useEffect(() => {
    const onRuntimeChange = () => {
      const sid = selectedIdRef.current;
      if (!sid) return;
      const tracked = getTrackedGoalForSession(sid);
      setGoal((prev) => (tracked === prev ? prev : tracked));
      goalRef.current = tracked;
      setHasScheduledTimer(hasScheduledGoalContinuation(sid));
    };
    window.addEventListener(GOAL_RUNTIME_CHANGED_EVENT, onRuntimeChange);
    return () => window.removeEventListener(GOAL_RUNTIME_CHANGED_EVENT, onRuntimeChange);
  }, []);

  const dispatchWithLedger = useCallback(
    (
      targetSid: string,
      goalId: string,
      turnNumber: number,
      userPrompt: string,
      sysDirective: string,
    ) => {
      const attempt = beginGoalDispatchAttempt(targetSid, goalId, turnNumber);
      try {
        dispatchRef.current(userPrompt, targetSid, sysDirective);
        markGoalDispatchAccepted(targetSid, goalId, attempt.attemptId);
      } catch (err) {
        finishGoalDispatchAttempt(targetSid, goalId, attempt.attemptId);
        throw err;
      }
    },
    [],
  );

  const scheduleContinuation = useCallback(
    (targetGoal: SessionGoalRecord, delayMs = CONTINUATION_DEBOUNCE_MS) => {
      const targetSid = targetGoal.sessionId;
      if (!targetSid) return;
      upsertTrackedGoal(targetGoal);
      scheduleSessionGoalContinuation(targetSid, targetGoal.id, delayMs, () => {
        const current = getTrackedGoalForSession(targetSid);
        if (!current || current.id !== targetGoal.id) return;
        if (current.status !== 'active' || current.waitingSince != null) return;
        const userPrompt = buildGoalUserPrompt('continue', current.objective, {
          turnNumber: current.turnsUsed + 1,
          lastReason: current.lastReason,
        });
        const sysDirective = buildGoalSystemDirective('continue', current.objective, {
          lastReason: current.lastReason,
        });
        dispatchWithLedger(targetSid, current.id, current.turnsUsed + 1, userPrompt, sysDirective);
      });
      if (selectedIdRef.current === targetSid) {
        setHasScheduledTimer(true);
      }
    },
    [dispatchWithLedger],
  );

  const armBackgroundTimersForGoal = useCallback(
    (record: SessionGoalRecord) => {
      const targetSid = record.sessionId;
      if (!targetSid) return;
      upsertTrackedGoal(record);

      if (record.status === 'usageLimited') {
        cancelGoalTimersForSession(targetSid, 'waiting');
        scheduleSessionGoalRecovery(targetSid, record, async () => {
          const current = getTrackedGoalForSession(targetSid);
          if (!current || current.id !== record.id || current.status !== 'usageLimited') return;
          try {
            const updated = await updateSessionGoal(current.id, {
              status: 'active',
              usageResetAt: null,
              waitingSince: null,
            });
            upsertTrackedGoal(updated);
            if (selectedIdRef.current === targetSid) {
              loadSeqRef.current += 1;
              goalRef.current = updated;
              setGoal(updated);
            }
            const userPrompt = buildGoalUserPrompt('continue', updated.objective, {
              turnNumber: updated.turnsUsed + 1,
              lastReason: updated.lastReason,
            });
            const sysDirective = buildGoalSystemDirective('continue', updated.objective, {
              lastReason: updated.lastReason,
            });
            dispatchWithLedger(
              targetSid,
              updated.id,
              updated.turnsUsed + 1,
              userPrompt,
              sysDirective,
            );
          } catch {
            // keep usageLimited state for manual resume or next online event
          }
        });
        return;
      }

      cancelGoalTimersForSession(targetSid, 'recovery');

      if (record.status === 'active' && record.waitingSince != null) {
        scheduleSessionGoalWaitingRecheck(targetSid, record, async () => {
          const current = getTrackedGoalForSession(targetSid);
          if (
            !current ||
            current.id !== record.id ||
            current.status !== 'active' ||
            current.waitingSince == null
          ) {
            return;
          }
          try {
            const updated = await updateSessionGoal(current.id, { waitingSince: null });
            upsertTrackedGoal(updated);
            if (selectedIdRef.current === targetSid) {
              loadSeqRef.current += 1;
              goalRef.current = updated;
              setGoal(updated);
            }
            const userPrompt = buildGoalUserPrompt('continue', updated.objective, {
              turnNumber: updated.turnsUsed + 1,
              lastReason: 'Periodic safety-net check after waiting period',
            });
            const sysDirective = buildGoalSystemDirective('continue', updated.objective, {
              lastReason: 'Periodic safety-net check after waiting period',
            });
            dispatchWithLedger(
              targetSid,
              updated.id,
              updated.turnsUsed + 1,
              userPrompt,
              sysDirective,
            );
          } catch {
            // ignore
          }
        });
        return;
      }

      cancelGoalTimersForSession(targetSid, 'waiting');
    },
    [dispatchWithLedger],
  );

  const maybeAutoResumeGoal = useCallback(
    (sid: string, found: SessionGoalRecord) => {
      const attemptState = classifyRestoredGoalAttempt(sid, found.id);
      if (attemptState === 'settle-accepted') {
        finishGoalDispatchAttempt(sid, found.id);
      }
      if (
        attemptState !== 'manual-review' &&
        found.status === 'active' &&
        found.waitingSince == null &&
        (found.maxTurns == null || found.turnsUsed < found.maxTurns) &&
        !streamingRef.current &&
        !bootResumedGoalIdsRef.current.has(found.id)
      ) {
        bootResumedGoalIdsRef.current.add(found.id);
        scheduleContinuation(found, 1500);
      }
    },
    [scheduleContinuation],
  );

  // Load session-bound goal when selectedId changes — NEVER cancel other sessions' background timers!
  useEffect(() => {
    const seq = ++loadSeqRef.current;
    setSyncError(null);
    if (!selectedId) {
      syncFromRuntime(null);
      return;
    }
    const cached = getTrackedGoalForSession(selectedId);
    if (cached) {
      goalRef.current = cached;
      setGoal(cached);
      const hasTimer = hasScheduledGoalContinuation(selectedId);
      setHasScheduledTimer(hasTimer);
      armBackgroundTimersForGoal(cached);
      if (!hasTimer) {
        maybeAutoResumeGoal(selectedId, cached);
      }
      return;
    }
    void fetchSessionGoal(selectedId)
      .then((found) => {
        if (loadSeqRef.current !== seq) return;
        if (!found) {
          setGoal(null);
          setHasScheduledTimer(false);
          return;
        }
        upsertTrackedGoal(found);
        goalRef.current = found;
        setGoal(found);
        armBackgroundTimersForGoal(found);
        maybeAutoResumeGoal(selectedId, found);
      })
      .catch(() => {
        if (loadSeqRef.current !== seq) return;
        setGoal(null);
      });
  }, [selectedId, syncFromRuntime, armBackgroundTimersForGoal, maybeAutoResumeGoal]);

  // Wake goals parked in active + waiting immediately when new session input arrives
  useEffect(() => {
    return subscribeGoalSessionIntervention((ev) => {
      if (ev.source === 'user_message') return;
      const current = getTrackedGoalForSession(ev.sessionId);
      if (!current || current.status !== 'active' || current.waitingSince == null) return;
      cancelGoalTimersForSession(ev.sessionId, 'waiting');
      void barrierRef.current.runSerialized(ev.sessionId, async () => {
        const latest = getTrackedGoalForSession(ev.sessionId);
        if (!latest || latest.id !== current.id || latest.status !== 'active' || latest.waitingSince == null) {
          return;
        }
        try {
          const updated = await updateSessionGoal(latest.id, { waitingSince: null });
          upsertTrackedGoal(updated);
          if (selectedIdRef.current === ev.sessionId) {
            loadSeqRef.current += 1;
            goalRef.current = updated;
            setGoal(updated);
          }
          scheduleContinuation(updated, 150);
        } catch {
          // keep waiting state on transient error
        }
      });
    });
  }, [scheduleContinuation]);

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

  const startGoal = useCallback(
    async (objective: string, limits: GoalLimits = DEFAULT_GOAL_LIMITS) => {
      const cleanObjective = objective.trim();
      if (!cleanObjective) return;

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
      cancelGoalTimersForSession(targetSessionId, 'all');

      const createdGoal = await createSessionGoal({
        sessionId: targetSessionId,
        objective: cleanObjective,
        limits,
      });
      setSyncError(null);
      loadSeqRef.current += 1;
      upsertTrackedGoal(createdGoal);
      goalRef.current = createdGoal;
      setGoal(createdGoal);
      recordGoalMilestone({
        sessionId: targetSessionId,
        goalId: createdGoal.id,
        kind: 'started',
        objective: createdGoal.objective,
        turnsUsed: createdGoal.turnsUsed,
        tokensUsed: createdGoal.tokensUsed,
      });

      const userPrompt = buildGoalUserPrompt('first', cleanObjective);
      const sysDirective = buildGoalSystemDirective('first', cleanObjective, {
        maxTurns: createdGoal.maxTurns,
        clarify: true,
      });
      dispatchWithLedger(targetSessionId, createdGoal.id, 1, userPrompt, sysDirective);
    },
    [activeHarness, workspaceRoot, onEnsureSessionSelected, dispatchWithLedger],
  );

  const updateGoal = useCallback(
    async (objective: string, limits: GoalLimits) => {
      const current = goalRef.current;
      if (!current || !current.sessionId) return;
      const sid = current.sessionId;
      await barrierRef.current.runSerialized(sid, async () => {
        const latest = getTrackedGoalForSession(sid) ?? current;
        const objectiveChanged = latest.objective.trim() !== objective.trim();
        const plan = planGoalEditTransition(latest, objective, limits);
        if (plan.retireActiveTurn) {
          cancelGoalTimersForSession(sid, 'all');
          stopStreamRef.current?.(sid);
        }
        try {
          const updated = await updateSessionGoal(latest.id, plan.patch);
          setSyncError(null);
          loadSeqRef.current += 1;
          upsertTrackedGoal(updated);
          armBackgroundTimersForGoal(updated);
          if (objectiveChanged) {
            recordGoalMilestone({
              sessionId: sid,
              goalId: updated.id,
              kind: 'objective_updated',
              objective: updated.objective,
              turnsUsed: updated.turnsUsed,
              tokensUsed: updated.tokensUsed,
            });
          }
          if (selectedIdRef.current === sid) {
            goalRef.current = updated;
            setGoal(updated);
          }
          if (plan.autoResume && updated.status === 'active') {
            scheduleContinuation(updated, 150);
          }
        } catch (err) {
          console.warn('[goal] updateSessionGoal failed in updateGoal', err);
          noteSyncError(err);
          throw err;
        }
      });
    },
    [armBackgroundTimersForGoal, scheduleContinuation, noteSyncError],
  );

  const pauseGoal = useCallback(async () => {
    const current = goalRef.current;
    if (!current || (current.status !== 'active' && current.status !== 'usageLimited')) return;
    const previous = current;
    cancelGoalTimersForSession(current.sessionId, 'all');
    setHasScheduledTimer(false);
    const optimistic: SessionGoalRecord = {
      ...current,
      status: 'paused',
      waitingSince: null,
      usageResetAt: null,
      updatedAt: Date.now(),
    };
    upsertTrackedGoal(optimistic);
    goalRef.current = optimistic;
    setGoal(optimistic);
    setPendingAction('pause');
    try {
      const updated = await updateSessionGoal(current.id, {
        status: 'paused',
        waitingSince: null,
        usageResetAt: null,
      });
      setSyncError(null);
      loadSeqRef.current += 1;
      upsertTrackedGoal(updated);
      if (selectedIdRef.current === updated.sessionId) {
        goalRef.current = updated;
        setGoal(updated);
      }
      if (updated.sessionId) {
        recordGoalMilestone({
          sessionId: updated.sessionId,
          goalId: updated.id,
          kind: 'paused',
          objective: updated.objective,
          turnsUsed: updated.turnsUsed,
          tokensUsed: updated.tokensUsed,
        });
      }
    } catch (err) {
      console.warn('[goal] updateSessionGoal failed in pauseGoal', err);
      upsertTrackedGoal(previous);
      if (selectedIdRef.current === previous.sessionId) {
        goalRef.current = previous;
        setGoal(previous);
      }
      noteSyncError(err);
    } finally {
      setPendingAction(null);
    }
  }, [noteSyncError]);

  const resumeGoal = useCallback(async () => {
    const current = goalRef.current;
    if (!current) return;
    const targetSid = current.sessionId;
    if (!targetSid) return;
    if (current.status === 'complete') return;
    if (current.status === 'budgetLimited' && exceedsGoalBudget(current)) {
      openEditDialog();
      return;
    }
    setPendingAction('resume');
    try {
      cancelGoalTimersForSession(targetSid, 'all');
      finishGoalDispatchAttempt(targetSid, current.id);
      const patch = {
        status: 'active' as const,
        noProgressStreak: 0,
        waitingSince: null,
        usageResetAt: null,
        networkFirstFailedAt: null,
        networkOnlineAttempts: 0,
      };
      let updated: SessionGoalRecord;
      try {
        updated = await updateSessionGoal(current.id, patch);
        setSyncError(null);
      } catch (err) {
        console.warn('[goal] updateSessionGoal failed on explicit resume, continuing locally', err);
        noteSyncError(err);
        updated = {
          ...current,
          ...patch,
          updatedAt: Date.now(),
        };
      }
      loadSeqRef.current += 1;
      upsertTrackedGoal(updated);
      goalRef.current = updated;
      setGoal(updated);
      bootResumedGoalIdsRef.current.add(updated.id);
      const userPrompt = buildGoalUserPrompt('continue', updated.objective, {
        turnNumber: updated.turnsUsed + 1,
        lastReason: updated.lastReason,
      });
      const sysDirective = buildGoalSystemDirective('continue', updated.objective, {
        lastReason: updated.lastReason,
      });
      dispatchWithLedger(targetSid, updated.id, updated.turnsUsed + 1, userPrompt, sysDirective);
    } finally {
      setPendingAction(null);
    }
  }, [openEditDialog, dispatchWithLedger, noteSyncError]);

  const clearGoal = useCallback(async () => {
    const current = goalRef.current;
    if (!current) return;
    const previous = current;
    cancelGoalTimersForSession(current.sessionId, 'all');
    removeTrackedGoal(current.sessionId);
    loadSeqRef.current += 1;
    goalRef.current = null;
    setGoal(null);
    setHasScheduledTimer(false);
    setPendingAction('clear');
    try {
      await deleteSessionGoal(current.id);
      setSyncError(null);
    } catch (err) {
      console.warn('[goal] deleteSessionGoal failed in clearGoal', err);
      upsertTrackedGoal(previous);
      if (selectedIdRef.current === previous.sessionId) {
        goalRef.current = previous;
        setGoal(previous);
      }
      noteSyncError(err);
    } finally {
      setPendingAction(null);
    }
  }, [noteSyncError]);

  const onUserStop = useCallback(() => {
    const sid = goalRef.current?.sessionId ?? selectedIdRef.current;
    cancelGoalTimersForSession(sid, 'all');
    setHasScheduledTimer(false);
    const current = goalRef.current;
    if (current && (current.status === 'active' || current.status === 'usageLimited')) {
      void pauseGoal();
    }
  }, [pauseGoal]);

  const onCompactionStorm = useCallback(async (sessionId: string) => {
    const targetGoal =
      getTrackedGoalForSession(sessionId) ??
      (goalRef.current?.sessionId === sessionId ? goalRef.current : null);
    if (!targetGoal || targetGoal.status !== 'active') return;
    cancelGoalTimersForSession(sessionId, 'all');
    try {
      const updated = await updateSessionGoal(targetGoal.id, {
        status: 'blocked',
        lastReason: COMPACTION_STORM_REASON,
        waitingSince: null,
        usageResetAt: null,
      });
      setSyncError(null);
      upsertTrackedGoal(updated);
      finishGoalDispatchAttempt(sessionId, targetGoal.id);
      recordGoalMilestone({
        sessionId,
        goalId: updated.id,
        kind: 'compaction_storm',
        objective: updated.objective,
        reason: COMPACTION_STORM_REASON,
        turnsUsed: updated.turnsUsed,
        tokensUsed: updated.tokensUsed,
      });
      if (selectedIdRef.current === sessionId) {
        loadSeqRef.current += 1;
        goalRef.current = updated;
        setGoal(updated);
        setHasScheduledTimer(false);
      }
    } catch (err) {
      console.warn('[goal] updateSessionGoal failed in onCompactionStorm', err);
      noteSyncError(err);
    }
  }, [noteSyncError]);

  const onTurnFinished = useCallback(
    async (payload: GoalTurnFinishPayload) => {
      if (!payload.sessionId) return;
      const sid = payload.sessionId;
      await barrierRef.current.runSerialized(sid, async () => {
        let targetGoal =
          getTrackedGoalForSession(sid) ??
          (goalRef.current?.sessionId === sid ? goalRef.current : null);

        if (!targetGoal) {
          if (payload.origin !== 'goal') return;
          if (!payload.sessionId) return;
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
          setSyncError(null);
          upsertTrackedGoal(updated);
          const resolvedOutcome: TurnEndOutcome =
            payload.turnEndOutcome ??
            (payload.aborted ? 'stopped' : payload.errored ? 'error' : 'completed');
          recordGoalTurnHistoryEntry({
            goalId: updated.id,
            sessionId: sid,
            turnNumber: updated.turnsUsed,
            outcome: resolvedOutcome,
            trigger: payload.turnEndTrigger,
            tokensUsed: payload.tokensThisTurn,
            verdictStatus: verdict?.status ?? null,
            reason: decision.patch.lastReason ?? verdict?.reason ?? null,
          });
          if (
            updated.status !== targetGoal.status &&
            (updated.status === 'complete' ||
              updated.status === 'blocked' ||
              updated.status === 'budgetLimited')
          ) {
            recordGoalMilestone({
              sessionId: sid,
              goalId: updated.id,
              kind: updated.status,
              objective: updated.objective,
              reason: updated.lastReason,
              turnsUsed: updated.turnsUsed,
              tokensUsed: updated.tokensUsed,
            });
          }
          armBackgroundTimersForGoal(updated);
          if (selectedIdRef.current === updated.sessionId) {
            loadSeqRef.current += 1;
            goalRef.current = updated;
            setGoal(updated);
          }
          // Background sessions continue autonomously even when the user switched tabs!
          if (decision.shouldContinue && updated.status === 'active') {
            scheduleContinuation(updated);
          }
        } catch (err) {
          console.warn('[goal] updateSessionGoal failed in onTurnFinished', err);
          noteSyncError(err);
          const fallback: SessionGoalRecord = {
            ...targetGoal,
            ...decision.patch,
            updatedAt: Date.now(),
          };
          upsertTrackedGoal(fallback);
          if (selectedIdRef.current === sid) {
            loadSeqRef.current += 1;
            goalRef.current = fallback;
            setGoal(fallback);
          }
        } finally {
          finishGoalDispatchAttempt(sid, targetGoal.id);
        }
      });
    },
    [armBackgroundTimersForGoal, scheduleContinuation, noteSyncError],
  );

  return {
    goal,
    hasScheduledTimer,
    syncError,
    pendingAction,
    clearSyncError,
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
    onCompactionStorm,
    onTurnFinished,
    cancelContinuationTimer,
  };
}
