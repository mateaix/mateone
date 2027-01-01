import { describe, expect, it } from 'vitest';
import { mergeSuggestionIntoDraft } from '../suggestionDraftMerge';

describe('mergeSuggestionIntoDraft', () => {
  it('auto-sends when draft is empty or whitespace-only', () => {
    const history = new Set<string>();
    expect(mergeSuggestionIntoDraft('', 'Summarize git diff', history)).toEqual({
      nextDraft: 'Summarize git diff',
      shouldAutoSend: true,
    });
    expect(mergeSuggestionIntoDraft('   \n\t  ', 'Inspect logs', history)).toEqual({
      nextDraft: 'Inspect logs',
      shouldAutoSend: true,
    });
  });

  it('prepends suggestion ahead of existing user draft without losing text', () => {
    const history = new Set<string>();
    const res = mergeSuggestionIntoDraft(
      'Please focus on src/auth.ts',
      'Audit security vulnerabilities',
      history,
    );
    expect(res.shouldAutoSend).toBe(false);
    expect(res.nextDraft).toBe('Audit security vulnerabilities\n\nPlease focus on src/auth.ts');
  });

  it('replaces an unedited prior suggestion on consecutive clicks while preserving user text below', () => {
    const history = new Set<string>();
    const first = mergeSuggestionIntoDraft(
      'Keep backwards compatibility',
      'Write unit tests',
      history,
    );
    expect(first.nextDraft).toBe('Write unit tests\n\nKeep backwards compatibility');

    const second = mergeSuggestionIntoDraft(first.nextDraft, 'Review PR changes', history);
    expect(second.shouldAutoSend).toBe(false);
    expect(second.nextDraft).toBe('Review PR changes\n\nKeep backwards compatibility');
  });

  it('replaces standalone unedited suggestion cleanly without duplicating', () => {
    const history = new Set<string>(['Old suggestion']);
    const res = mergeSuggestionIntoDraft('Old suggestion', 'New suggestion', history);
    expect(res.shouldAutoSend).toBe(false);
    expect(res.nextDraft).toBe('New suggestion');
  });
});
