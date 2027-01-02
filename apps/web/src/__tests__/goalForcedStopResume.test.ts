import { beforeEach, describe, expect, it } from 'vitest';
import useSessionGoalSource from '../features/workspace/useSessionGoal.ts?raw';
import goalIndicatorSource from '../features/workspace/GoalIndicator.tsx?raw';
import { isLocalOnlyMcpRuntimePath } from '../lib/api';
import { resolveTurnChangeSetForPersistence } from '../features/workspace/workspaceTurnExecutor';
import {
  beginGoalDispatchAttempt,
  classifyRestoredGoalAttempt,
  clearGoalAttemptLedger,
  finishGoalDispatchAttempt,
} from '../features/workspace/goalAttemptLedger';

describe('Forced-stop goal resume hardening', () => {
  beforeEach(() => {
    clearGoalAttemptLedger();
  });

  it('auto-resumes cached goals hydrated by sidebar and never swallows resume failures', () => {
    expect(useSessionGoalSource).toContain('maybeAutoResumeGoal(selectedId, cached)');
    expect(useSessionGoalSource).toContain('maybeAutoResumeGoal(selectedId, found)');
    expect(useSessionGoalSource).toContain('fetchSessionGoal(payload.sessionId)');
    expect(useSessionGoalSource).toContain(
      "console.warn('[goal] updateSessionGoal failed on explicit resume, continuing locally', err)",
    );
    expect(useSessionGoalSource).toContain(
      "console.warn('[goal] updateSessionGoal failed in onTurnFinished', err)",
    );
    expect(useSessionGoalSource).toContain('syncError');
    expect(useSessionGoalSource).toContain('clearSyncError');
    expect(goalIndicatorSource).toContain('data-testid="goal-indicator-sync-error"');
    // Explicit resume must clear stale ledger lock before dispatching
    const resumeIdx = useSessionGoalSource.indexOf('const resumeGoal = useCallback');
    expect(resumeIdx).toBeGreaterThan(-1);
    const resumeSlice = useSessionGoalSource.slice(resumeIdx, resumeIdx + 1800);
    expect(resumeSlice).toContain('finishGoalDispatchAttempt(targetSid, current.id)');
    expect(resumeSlice).toContain('dispatchWithLedger(targetSid, updated.id');
  });

  it('blocks blind auto-resume on unconfirmed attempting state until explicit finish unlocks it', () => {
    const att = beginGoalDispatchAttempt('sess_force_stop', 'goal_force_stop', 1, 1000);
    expect(att.phase).toBe('attempting');
    expect(classifyRestoredGoalAttempt('sess_force_stop', 'goal_force_stop')).toBe('manual-review');

    // Explicit resume clears stale lock, allowing subsequent turns to proceed ordinarily
    expect(finishGoalDispatchAttempt('sess_force_stop', 'goal_force_stop')).toBe(true);
    expect(classifyRestoredGoalAttempt('sess_force_stop', 'goal_force_stop')).toBe('ordinary');
  });

  it('routes local-only MCP endpoints to local runtime without touching cloud CRUD routes', () => {
    expect(isLocalOnlyMcpRuntimePath('/api/v1/mcp/discover-local')).toBe(true);
    expect(isLocalOnlyMcpRuntimePath('/api/v1/mcp/duplicates?foo=1')).toBe(true);
    expect(isLocalOnlyMcpRuntimePath('/api/v1/mcp/import-local')).toBe(true);
    expect(isLocalOnlyMcpRuntimePath('/api/v1/mcp/servers/srv_123/test')).toBe(true);
    expect(isLocalOnlyMcpRuntimePath('/api/v1/mcp/servers/srv_123/call')).toBe(true);
    expect(isLocalOnlyMcpRuntimePath('/api/v1/mcp/servers')).toBe(false);
    expect(isLocalOnlyMcpRuntimePath('/api/v1/mcp/servers/srv_123')).toBe(false);
    expect(isLocalOnlyMcpRuntimePath('/api/v1/goals/g1')).toBe(false);
  });

  it('suppresses stray external changeSets on zero-tool turns', () => {
    const sample = {
      turnId: 't1',
      sessionId: 's1',
      recordedAtMs: 1,
      totalAdded: 10,
      totalRemoved: 0,
      revertedPaths: [],
      files: [{ path: 'README.md', kind: 'modified' as const, addedLines: 10, removedLines: 0, hunks: [] }],
    };
    expect(resolveTurnChangeSetForPersistence(sample, 0)).toBeNull();
    expect(resolveTurnChangeSetForPersistence(sample, 2)).toBe(sample);
    expect(resolveTurnChangeSetForPersistence(null, 3)).toBeNull();
  });
});
