import type { AttachedContextChip } from './composerPalette';

export type PreDispatchStopRecovery =
  | { action: 'none' }
  | {
      action: 'restore_draft';
      text: string;
      chips: AttachedContextChip[];
      quotedText: string | null;
    }
  | {
      action: 'pause_queue';
      entry: {
        text: string;
        chips: AttachedContextChip[];
        quotedText: string | null;
      };
    };

/**
 * Decide how to preserve a user turn when cancelled/aborted before persistence.
 * Empty composer restores the cancelled draft directly; non-empty composer pushes
 * the cancelled payload into the paused queue so in-progress typing is never clobbered.
 */
export function resolvePreDispatchStopRecovery(input: {
  skipUserPersistence: boolean;
  cancelledText: string;
  cancelledChips: AttachedContextChip[];
  cancelledQuote: string | null;
  currentDraft: string;
  currentChipsCount: number;
  currentQuote: string | null;
}): PreDispatchStopRecovery {
  if (input.skipUserPersistence) {
    return { action: 'none' };
  }
  const hasCancelledPayload = Boolean(
    input.cancelledText.trim() ||
      input.cancelledChips.length > 0 ||
      input.cancelledQuote?.trim(),
  );
  if (!hasCancelledPayload) {
    return { action: 'none' };
  }
  const composerEmpty =
    !input.currentDraft.trim() &&
    input.currentChipsCount === 0 &&
    !input.currentQuote?.trim();
  if (composerEmpty) {
    return {
      action: 'restore_draft',
      text: input.cancelledText,
      chips: input.cancelledChips,
      quotedText: input.cancelledQuote,
    };
  }
  return {
    action: 'pause_queue',
    entry: {
      text: input.cancelledText,
      chips: input.cancelledChips,
      quotedText: input.cancelledQuote,
    },
  };
}
