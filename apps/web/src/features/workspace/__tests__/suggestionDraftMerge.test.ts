import { describe, expect, it } from 'vitest';
import {
  createSuggestionDraftTracker,
  invalidateActiveSuggestion,
  mergeSuggestionIntoDraft,
} from '../suggestionDraftMerge';

describe('mergeSuggestionIntoDraft', () => {
  it('auto-sends when draft is empty or whitespace-only', () => {
    const tracker = createSuggestionDraftTracker();
    expect(mergeSuggestionIntoDraft('', 'Summarize git diff', tracker)).toEqual({
      nextDraft: 'Summarize git diff',
      shouldAutoSend: true,
    });
    expect(mergeSuggestionIntoDraft('   \n\t  ', 'Inspect logs', tracker)).toEqual({
      nextDraft: 'Inspect logs',
      shouldAutoSend: true,
    });
  });

  it('prepends suggestion ahead of existing user draft without losing text', () => {
    const tracker = createSuggestionDraftTracker();
    const res = mergeSuggestionIntoDraft(
      'Please focus on src/auth.ts',
      'Audit security vulnerabilities',
      tracker,
    );
    expect(res.shouldAutoSend).toBe(false);
    expect(res.nextDraft).toBe('Audit security vulnerabilities\n\nPlease focus on src/auth.ts');
  });

  it('replaces an unedited prior suggestion on consecutive clicks while preserving user text below', () => {
    const tracker = createSuggestionDraftTracker();
    const first = mergeSuggestionIntoDraft(
      'Keep backwards compatibility',
      'Write unit tests',
      tracker,
    );
    expect(first.nextDraft).toBe('Write unit tests\n\nKeep backwards compatibility');

    const second = mergeSuggestionIntoDraft(first.nextDraft, 'Review PR changes', tracker);
    expect(second.shouldAutoSend).toBe(false);
    expect(second.nextDraft).toBe('Review PR changes\n\nKeep backwards compatibility');
  });

  it('replaces standalone unedited suggestion cleanly without duplicating', () => {
    const tracker = createSuggestionDraftTracker();
    tracker.activeSuggestion = 'Old suggestion';
    const res = mergeSuggestionIntoDraft('Old suggestion', 'New suggestion', tracker);
    expect(res.shouldAutoSend).toBe(false);
    expect(res.nextDraft).toBe('New suggestion');
  });

  it('preserves manually typed draft identical to a prior suggestion after invalidation', () => {
    const tracker = createSuggestionDraftTracker();
    mergeSuggestionIntoDraft('', 'Old suggestion', tracker);
    invalidateActiveSuggestion(tracker);
    const res = mergeSuggestionIntoDraft('Old suggestion', 'New suggestion', tracker);
    expect(res.shouldAutoSend).toBe(false);
    expect(res.nextDraft).toBe('New suggestion\n\nOld suggestion');
  });
});
