export interface MergeSuggestionResult {
  nextDraft: string;
  shouldAutoSend: boolean;
}

function stripLeadingUneditedSuggestion(
  draft: string,
  insertedHistory: ReadonlySet<string>,
): string {
  const trimmedDraft = draft.trimStart();
  let longestMatchLen = 0;

  for (const prev of insertedHistory) {
    const cleanPrev = prev.trim();
    if (!cleanPrev || cleanPrev.length <= longestMatchLen) continue;
    if (trimmedDraft === cleanPrev) {
      longestMatchLen = cleanPrev.length;
    } else if (trimmedDraft.startsWith(`${cleanPrev}\n\n`)) {
      longestMatchLen = cleanPrev.length + 2;
    } else if (trimmedDraft.startsWith(`${cleanPrev}\n`)) {
      longestMatchLen = cleanPrev.length + 1;
    }
  }

  if (longestMatchLen === 0) return draft;
  return trimmedDraft.slice(longestMatchLen).trimStart();
}

export function mergeSuggestionIntoDraft(
  currentDraft: string,
  nextSuggestion: string,
  insertedHistory: Set<string>,
): MergeSuggestionResult {
  const cleanSuggestion = nextSuggestion.trim();
  if (!cleanSuggestion) {
    return { nextDraft: currentDraft, shouldAutoSend: false };
  }

  if (!currentDraft.trim()) {
    insertedHistory.add(cleanSuggestion);
    return { nextDraft: cleanSuggestion, shouldAutoSend: true };
  }

  const remaining = stripLeadingUneditedSuggestion(currentDraft, insertedHistory).trim();
  insertedHistory.add(cleanSuggestion);

  if (!remaining) {
    return { nextDraft: cleanSuggestion, shouldAutoSend: false };
  }

  return {
    nextDraft: `${cleanSuggestion}\n\n${remaining}`,
    shouldAutoSend: false,
  };
}
