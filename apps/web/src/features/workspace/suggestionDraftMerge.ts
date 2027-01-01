export interface MergeSuggestionResult {
  nextDraft: string;
  shouldAutoSend: boolean;
}

export interface SuggestionDraftTracker {
  activeSuggestion: string | null;
}

export function createSuggestionDraftTracker(): SuggestionDraftTracker {
  return { activeSuggestion: null };
}

export function invalidateActiveSuggestion(tracker: SuggestionDraftTracker): void {
  tracker.activeSuggestion = null;
}

function stripLeadingUneditedSuggestion(
  draft: string,
  activeSuggestion: string | null,
): string {
  const cleanPrev = activeSuggestion?.trim() ?? '';
  if (!cleanPrev) return draft;
  const trimmedDraft = draft.trimStart();

  let matchLen = 0;
  if (trimmedDraft === cleanPrev) {
    matchLen = cleanPrev.length;
  } else if (trimmedDraft.startsWith(`${cleanPrev}\n\n`)) {
    matchLen = cleanPrev.length + 2;
  } else if (trimmedDraft.startsWith(`${cleanPrev}\n`)) {
    matchLen = cleanPrev.length + 1;
  }

  if (matchLen === 0) return draft;
  return trimmedDraft.slice(matchLen).trimStart();
}

export function mergeSuggestionIntoDraft(
  currentDraft: string,
  nextSuggestion: string,
  tracker: SuggestionDraftTracker,
): MergeSuggestionResult {
  const cleanSuggestion = nextSuggestion.trim();
  if (!cleanSuggestion) {
    return { nextDraft: currentDraft, shouldAutoSend: false };
  }

  if (!currentDraft.trim()) {
    tracker.activeSuggestion = cleanSuggestion;
    return { nextDraft: cleanSuggestion, shouldAutoSend: true };
  }

  const remaining = stripLeadingUneditedSuggestion(currentDraft, tracker.activeSuggestion).trim();
  tracker.activeSuggestion = cleanSuggestion;

  if (!remaining) {
    return { nextDraft: cleanSuggestion, shouldAutoSend: false };
  }

  return {
    nextDraft: `${cleanSuggestion}\n\n${remaining}`,
    shouldAutoSend: false,
  };
}
