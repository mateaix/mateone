import { beforeEach, describe, expect, it } from 'vitest';
import {
  IME_ESCAPE_GRACE_MS,
  getImeGuardState,
  isImeKeyEvent,
  recordImeCompositionEnd,
  recordImeCompositionStart,
  resetImeGuardState,
} from '../features/workspace/imeGuard';
import { resolveWorkspaceShortcutAction } from '../features/workspace/useWorkspaceShortcuts';
import { resolvePreDispatchStopRecovery } from '../features/workspace/preDispatchStopRecovery';
import {
  DEFAULT_MESSAGE_WINDOW_SIZE,
  MESSAGE_WINDOW_LOAD_STEP,
  computeMessageWindow,
  computeNextLoadBatch,
  expandWindowForMessageIndex,
} from '../features/workspace/messageStreamWindow';
import type { AttachedContextChip } from '../features/workspace/composerPalette';

describe('IME composition guard', () => {
  beforeEach(() => {
    resetImeGuardState();
  });

  it('blocks events when isComposing, keyCode 229, which 229, or Process key is set', () => {
    expect(isImeKeyEvent({ key: 'Escape', isComposing: true })).toBe(true);
    expect(isImeKeyEvent({ key: 'Escape', isComposing: false, keyCode: 229 })).toBe(true);
    expect(isImeKeyEvent({ key: 'Escape', isComposing: false, which: 229 })).toBe(true);
    expect(isImeKeyEvent({ key: 'Process', isComposing: false })).toBe(true);
    expect(isImeKeyEvent({ key: 'Escape', isComposing: false, keyCode: 27 })).toBe(false);
  });

  it('blocks trailing Escape within IME_ESCAPE_GRACE_MS after compositionend and releases after', () => {
    recordImeCompositionStart();
    expect(isImeKeyEvent({ key: 'Escape' }, getImeGuardState(), 1000)).toBe(true);

    recordImeCompositionEnd(1000);
    expect(isImeKeyEvent({ key: 'Escape' }, getImeGuardState(), 1025)).toBe(true);
    expect(
      isImeKeyEvent({ key: 'Escape' }, getImeGuardState(), 1000 + IME_ESCAPE_GRACE_MS),
    ).toBe(true);
    expect(
      isImeKeyEvent({ key: 'Escape' }, getImeGuardState(), 1000 + IME_ESCAPE_GRACE_MS + 60),
    ).toBe(false);
    expect(isImeKeyEvent({ key: 'Enter' }, getImeGuardState(), 1025)).toBe(false);
  });

  it('prevents Escape from stopping stream during IME or while already stopping', () => {
    const baseCtx = {
      streaming: true,
      stopping: false,
      inspectorOpen: false,
      triggerActive: false,
      hasOpenDialog: false,
    };

    expect(
      resolveWorkspaceShortcutAction(
        { key: 'Escape', metaKey: false, ctrlKey: false, keyCode: 229 },
        baseCtx,
      ),
    ).toBeNull();
    expect(
      resolveWorkspaceShortcutAction(
        { key: 'Escape', metaKey: false, ctrlKey: false, recentlyEndedComposition: true },
        baseCtx,
      ),
    ).toBeNull();
    expect(
      resolveWorkspaceShortcutAction(
        { key: 'Escape', metaKey: false, ctrlKey: false },
        { ...baseCtx, stopping: true },
      ),
    ).toBeNull();
    expect(
      resolveWorkspaceShortcutAction(
        { key: 'Escape', metaKey: false, ctrlKey: false },
        baseCtx,
      ),
    ).toBe('stop-stream');
  });
});

describe('resolvePreDispatchStopRecovery', () => {
  const sampleChips: AttachedContextChip[] = [
    { key: 'file:src/App.tsx', type: 'file', label: 'src/App.tsx', path: 'src/App.tsx' },
  ];

  it('restores cancelled draft, chips, and quote when composer is empty', () => {
    const res = resolvePreDispatchStopRecovery({
      skipUserPersistence: false,
      cancelledText: 'Review this patch',
      cancelledChips: sampleChips,
      cancelledQuote: 'quoted line',
      currentDraft: '   ',
      currentChipsCount: 0,
      currentQuote: null,
    });
    expect(res).toEqual({
      action: 'restore_draft',
      text: 'Review this patch',
      chips: sampleChips,
      quotedText: 'quoted line',
    });
  });

  it('routes cancelled payload to paused queue when user already typed new content', () => {
    const res = resolvePreDispatchStopRecovery({
      skipUserPersistence: false,
      cancelledText: 'Original prompt',
      cancelledChips: sampleChips,
      cancelledQuote: null,
      currentDraft: 'New follow-up draft',
      currentChipsCount: 0,
      currentQuote: null,
    });
    expect(res).toEqual({
      action: 'pause_queue',
      entry: {
        text: 'Original prompt',
        chips: sampleChips,
        quotedText: null,
      },
    });
  });

  it('returns none when user message was already persisted or payload is empty', () => {
    expect(
      resolvePreDispatchStopRecovery({
        skipUserPersistence: true,
        cancelledText: 'Retry prompt',
        cancelledChips: [],
        cancelledQuote: null,
        currentDraft: '',
        currentChipsCount: 0,
        currentQuote: null,
      }),
    ).toEqual({ action: 'none' });

    expect(
      resolvePreDispatchStopRecovery({
        skipUserPersistence: false,
        cancelledText: '  ',
        cancelledChips: [],
        cancelledQuote: '',
        currentDraft: '',
        currentChipsCount: 0,
        currentQuote: null,
      }),
    ).toEqual({ action: 'none' });
  });
});

describe('messageStreamWindow', () => {
  it('shows all messages when totalCount is within window', () => {
    expect(computeMessageWindow(24, DEFAULT_MESSAGE_WINDOW_SIZE)).toEqual({
      startIndex: 0,
      hiddenCount: 0,
      effectiveVisibleCount: 24,
    });
    expect(computeMessageWindow(0, DEFAULT_MESSAGE_WINDOW_SIZE)).toEqual({
      startIndex: 0,
      hiddenCount: 0,
      effectiveVisibleCount: 0,
    });
  });

  it('slices long sessions from the tail accurately', () => {
    expect(computeMessageWindow(120, 40)).toEqual({
      startIndex: 80,
      hiddenCount: 80,
      effectiveVisibleCount: 40,
    });
  });

  it('expands window with context margin when jumping to an older message', () => {
    expect(expandWindowForMessageIndex(120, 40, 15, 6)).toBe(111);
    expect(expandWindowForMessageIndex(120, 40, 2, 6)).toBe(120);
    expect(expandWindowForMessageIndex(120, 40, 100)).toBe(40);
    expect(expandWindowForMessageIndex(120, 40, -1)).toBe(40);
  });

  it('caps each load batch cleanly', () => {
    expect(computeNextLoadBatch(18)).toBe(18);
    expect(computeNextLoadBatch(90)).toBe(MESSAGE_WINDOW_LOAD_STEP);
    expect(computeNextLoadBatch(0)).toBe(0);
  });
});
