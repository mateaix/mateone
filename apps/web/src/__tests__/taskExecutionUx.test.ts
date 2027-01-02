import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messageStreamSrc from '../features/workspace/WorkspaceMessageStream.tsx?raw';
import modelPickerSrc from '../features/workspace/UnifiedModelPickerPopover.tsx?raw';
import sessionGoalSrc from '../features/workspace/useSessionGoal.ts?raw';
import zhCn from '../i18n/locales/zh-CN.json';
import en from '../i18n/locales/en.json';
import ja from '../i18n/locales/ja.json';
import ko from '../i18n/locales/ko.json';
import es from '../i18n/locales/es.json';
import {
  STOP_SETTLE_MS,
  clearPendingStop,
  isStopPending,
  resetPendingStopsForTests,
  trackStop,
} from '../features/workspace/pendingStopTracker';
import {
  beginDecisionInFlight,
  getDecisionInFlight,
  resetDecisionsInFlightForTests,
} from '../features/workspace/inFlightDecisionStore';
import { createTurnStopRegistry } from '../features/workspace/turnEndClassifier';
import { shouldAutoRetryOnModelSwitch } from '../features/workspace/modelSwitchRecovery';
import { resolveComposerRuntimeStatus } from '../features/workspace/composerRuntimeStatus';
import { extractContextOverflowDetail } from '../features/workspace/contextCompaction';

const NEW_I18N_KEYS = [
  'askCard.submitting',
  'askCard.submitFailed',
  'eng.perm.submitting',
  'eng.perm.submitFailed',
  'queue.steering',
  'stream.slowWaitHint',
  'runtimeStatus.stopping',
  'runtimeStatus.reconnecting',
  'runtimeStatus.waitingPermission',
  'runtimeStatus.queuedWaiting',
  'runtimeStatus.backgroundGoal',
  'errorBanner.contextOverflowTag',
  'errorBanner.contextOverflowDesc',
  'errorBanner.compactContextBtn',
  'scheduler.noticeToggleFailed',
  'scheduler.noticeAbortFailed',
];

describe('pendingStopTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetPendingStopsForTests();
  });

  afterEach(() => {
    resetPendingStopsForTests();
    vi.useRealTimers();
  });

  it('tracks, deduplicates, and releases pending stops', () => {
    const releaseA = trackStop('turn:s1');
    expect(isStopPending('turn:s1')).toBe(true);
    expect(isStopPending('turn:s2')).toBe(false);

    const releaseB = trackStop('turn:s1');
    expect(isStopPending('turn:s1')).toBe(true);

    releaseA();
    expect(isStopPending('turn:s1')).toBe(false);

    // Calling duplicate release is a safe no-op
    releaseB();
    expect(isStopPending('turn:s1')).toBe(false);
  });

  it('clears explicitly via clearPendingStop and auto-settles after STOP_SETTLE_MS', () => {
    trackStop('sched-run:r1');
    expect(isStopPending('sched-run:r1')).toBe(true);
    clearPendingStop('sched-run:r1');
    expect(isStopPending('sched-run:r1')).toBe(false);

    trackStop('sched-run:r2');
    vi.advanceTimersByTime(STOP_SETTLE_MS - 1);
    expect(isStopPending('sched-run:r2')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isStopPending('sched-run:r2')).toBe(false);
  });
});

describe('inFlightDecisionStore', () => {
  afterEach(() => {
    resetDecisionsInFlightForTests();
  });

  it('tracks concurrent keys independently and ignores stale release', () => {
    const release1 = beginDecisionInFlight('s1:req1', 'allow_once');
    const release2 = beginDecisionInFlight('s1:req2', 'reject');
    expect(getDecisionInFlight('s1:req1')).toBe('allow_once');
    expect(getDecisionInFlight('s1:req2')).toBe('reject');

    // Overwrite action on same key; old release must not clear newer action
    const release1New = beginDecisionInFlight('s1:req1', 'allow_session');
    release1();
    expect(getDecisionInFlight('s1:req1')).toBe('allow_session');

    release1New();
    expect(getDecisionInFlight('s1:req1')).toBeNull();
    expect(getDecisionInFlight('s1:req2')).toBe('reject');

    release2();
    expect(getDecisionInFlight('s1:req2')).toBeNull();
  });
});

describe('turnEndClassifier forgetWithdrawnStop', () => {
  it('clears withdrawn pre-dispatch stop and prevents mislabeling subsequent turns', () => {
    const reg = createTurnStopRegistry();
    const g1 = reg.beginTurn('sess_1');
    reg.noteStop('sess_1', 'stop_button');
    expect(reg.hasPendingStop('sess_1')).toBe(true);

    reg.forgetWithdrawnStop('sess_1', g1);
    expect(reg.hasPendingStop('sess_1')).toBe(false);
    expect(reg.consumeStop('sess_1', g1)).toBeNull();

    // Subsequent stop before a new turn is begun must not attach to withdrawn gen
    reg.noteStop('sess_1', 'escape');
    expect(reg.hasPendingStop('sess_1')).toBe(false);

    // Next real turn starts cleanly
    const g2 = reg.beginTurn('sess_1');
    expect(reg.consumeStop('sess_1', g2)).toBeNull();
  });

  it('rolls back only the withdrawn generation when a prior turn already completed', () => {
    const reg = createTurnStopRegistry();
    const g1 = reg.beginTurn('sess_2');
    const g2 = reg.beginTurn('sess_2');
    reg.noteStop('sess_2', 'stop_button');
    reg.forgetWithdrawnStop('sess_2', g2);
    expect(reg.hasPendingStop('sess_2')).toBe(false);
    expect(reg.consumeStop('sess_2', g1)).toBeNull();
    expect(reg.consumeStop('sess_2', g2)).toBeNull();
  });
});

describe('modelSwitchRecovery', () => {
  const base = {
    previousSelection: 'cloud::openai::gpt-4o',
    nextSelection: 'cloud::anthropic::claude-sonnet',
    streaming: false,
    errorText: 'HTTP 429 rate limit exceeded',
    hasHeldQueue: false,
    lastUserPrompt: 'Analyze the diff',
    isCompareMode: false,
    stoppedBeforeDispatchNotice: 'Stopped before dispatch.',
  };

  it('retries failed turn on confirmed model switch', () => {
    expect(shouldAutoRetryOnModelSwitch(base)).toBe('retry_failed_turn');
  });

  it('resumes held queue ahead of retrying last prompt', () => {
    expect(shouldAutoRetryOnModelSwitch({ ...base, hasHeldQueue: true })).toBe('resume_held_queue');
  });

  it('returns none for compare mode, streaming, same selection, empty selection, or user stop', () => {
    expect(shouldAutoRetryOnModelSwitch({ ...base, isCompareMode: true })).toBe('none');
    expect(shouldAutoRetryOnModelSwitch({ ...base, streaming: true })).toBe('none');
    expect(shouldAutoRetryOnModelSwitch({ ...base, nextSelection: base.previousSelection })).toBe('none');
    expect(shouldAutoRetryOnModelSwitch({ ...base, nextSelection: 'none' })).toBe('none');
    expect(shouldAutoRetryOnModelSwitch({ ...base, errorText: 'Stopped before dispatch.' })).toBe('none');
    expect(shouldAutoRetryOnModelSwitch({ ...base, errorText: '已停止发送' })).toBe('none');
    expect(shouldAutoRetryOnModelSwitch({ ...base, errorText: 'Permission rejected by user' })).toBe('none');
    expect(shouldAutoRetryOnModelSwitch({ ...base, errorText: null })).toBe('none');
  });
});

describe('composerRuntimeStatus', () => {
  const idle = {
    streaming: false,
    stopping: false,
    reconnecting: false,
    pendingPermissionsCount: 0,
    queuedCount: 0,
    queueHeld: false,
    activeBackgroundGoalCount: 0,
  };

  it('prioritizes stopping > reconnecting > waiting_permission > queued_waiting > background_goal > none', () => {
    expect(resolveComposerRuntimeStatus(idle)).toEqual({ kind: 'none' });
    expect(resolveComposerRuntimeStatus({ ...idle, activeBackgroundGoalCount: 2 })).toEqual({
      kind: 'background_goal',
      count: 2,
    });
    expect(
      resolveComposerRuntimeStatus({ ...idle, activeBackgroundGoalCount: 2, queuedCount: 3 }),
    ).toEqual({ kind: 'queued_waiting', count: 3 });
    expect(
      resolveComposerRuntimeStatus({ ...idle, queuedCount: 3, queueHeld: true }),
    ).toEqual({ kind: 'none' });
    expect(
      resolveComposerRuntimeStatus({ ...idle, queuedCount: 3, pendingPermissionsCount: 1 }),
    ).toEqual({ kind: 'waiting_permission', count: 1 });
    expect(
      resolveComposerRuntimeStatus({
        ...idle,
        streaming: true,
        reconnecting: true,
        pendingPermissionsCount: 2,
      }),
    ).toEqual({ kind: 'reconnecting' });
    expect(
      resolveComposerRuntimeStatus({
        ...idle,
        streaming: true,
        stopping: true,
        reconnecting: true,
      }),
    ).toEqual({ kind: 'stopping' });
  });
});

describe('extractContextOverflowDetail', () => {
  it('preserves native provider token limits and returns null for non-overflow errors', () => {
    const raw =
      '[CLI_CONTEXT_OVERFLOW] maximum context length is 128000 tokens, however your messages resulted in 142310 tokens.';
    expect(extractContextOverflowDetail(raw)).toBe(
      'maximum context length is 128000 tokens, however your messages resulted in 142310 tokens.',
    );
    expect(extractContextOverflowDetail('HTTP 500 internal server error')).toBeNull();
    expect(extractContextOverflowDetail('')).toBeNull();
  });

  it('truncates excessively long overflow diagnostics to 240 chars', () => {
    const longMsg = `prompt is too long: ${'x'.repeat(400)}`;
    const detail = extractContextOverflowDetail(longMsg);
    expect(detail).not.toBeNull();
    expect(detail!.length).toBe(240);
    expect(detail!.endsWith('...')).toBe(true);
  });
});

describe('source contracts & i18n parity', () => {
  it('localizes slow wait hint in WorkspaceMessageStream', () => {
    expect(messageStreamSrc).toContain("t('stream.slowWaitHint')");
    expect(messageStreamSrc).not.toContain('模型深度思考中，首字较慢属正常');
  });

  it('emits onSelectionApplied only on model change and not on effort tweak', () => {
    expect(modelPickerSrc).toContain('onSelectionApplied?.(opt.value, prevValue)');
    const effortLine = modelPickerSrc
      .split('\n')
      .find((line: string) => line.includes('writeEffortForSelection(opt.value, lvl)'));
    expect(effortLine).toBeTruthy();
    expect(effortLine).not.toContain('onSelectionApplied');
  });

  it('rolls back optimistic goal state on error in pauseGoal and clearGoal', () => {
    const pauseIdx = sessionGoalSrc.indexOf('const pauseGoal =');
    const clearIdx = sessionGoalSrc.indexOf('const clearGoal =');
    const pauseBlock = sessionGoalSrc.slice(
      pauseIdx,
      sessionGoalSrc.indexOf('const resumeGoal =', pauseIdx),
    );
    const clearBlock = sessionGoalSrc.slice(
      clearIdx,
      sessionGoalSrc.indexOf('const onUserStop =', clearIdx),
    );
    expect(pauseBlock).toContain('upsertTrackedGoal(previous)');
    expect(pauseBlock).toContain('setGoal(previous)');
    expect(clearBlock).toContain('upsertTrackedGoal(previous)');
    expect(clearBlock).toContain('setGoal(previous)');
  });

  it('contains all 16 new keys with identical key sets across all 5 locales', () => {
    const bundles: Array<[string, Record<string, string>]> = [
      ['zh-CN.json', zhCn],
      ['en.json', en],
      ['ja.json', ja],
      ['ko.json', ko],
      ['es.json', es],
    ];
    const base = Object.keys(zhCn).sort();
    for (const [file, parsed] of bundles) {
      for (const k of NEW_I18N_KEYS) {
        expect(parsed[k], `missing ${k} in ${file}`).toBeTruthy();
      }
      expect(Object.keys(parsed).sort(), `parity mismatch in ${file}`).toEqual(base);
    }
  });
});
