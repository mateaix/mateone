import { useCallback, useRef } from 'react';

export const MAX_PROMPT_HISTORY = 50;
export const PROMPT_HISTORY_STORAGE_KEY = 'mateone.composer.promptHistory.v1';

export function pushPromptHistory(
  entries: string[],
  prompt: string,
  max = MAX_PROMPT_HISTORY,
): string[] {
  const trimmed = prompt.trim();
  if (!trimmed) return entries;
  if (entries[entries.length - 1] === trimmed) return entries;
  const next = [...entries, trimmed];
  return next.length > max ? next.slice(next.length - max) : next;
}

export interface HistoryNavState {
  entries: string[];
  index: number;
  savedDraft: string;
}

export interface HistoryNavResult {
  nextIndex: number;
  nextDraft: string;
  nextSavedDraft: string;
  changed: boolean;
}

export function stepPromptHistory(
  state: HistoryNavState,
  direction: 'up' | 'down',
  currentDraft: string,
): HistoryNavResult {
  const { entries, index, savedDraft } = state;
  if (entries.length === 0) {
    return { nextIndex: index, nextDraft: currentDraft, nextSavedDraft: savedDraft, changed: false };
  }
  if (direction === 'up') {
    if (index === -1) {
      const targetIdx = entries.length - 1;
      return {
        nextIndex: targetIdx,
        nextDraft: entries[targetIdx],
        nextSavedDraft: currentDraft,
        changed: true,
      };
    }
    if (index === 0) {
      return { nextIndex: 0, nextDraft: currentDraft, nextSavedDraft: savedDraft, changed: false };
    }
    const targetIdx = index - 1;
    return {
      nextIndex: targetIdx,
      nextDraft: entries[targetIdx],
      nextSavedDraft: savedDraft,
      changed: true,
    };
  }
  // direction === 'down'
  if (index === -1) {
    return { nextIndex: -1, nextDraft: currentDraft, nextSavedDraft: savedDraft, changed: false };
  }
  if (index < entries.length - 1) {
    const targetIdx = index + 1;
    return {
      nextIndex: targetIdx,
      nextDraft: entries[targetIdx],
      nextSavedDraft: savedDraft,
      changed: true,
    };
  }
  return {
    nextIndex: -1,
    nextDraft: savedDraft,
    nextSavedDraft: '',
    changed: true,
  };
}

function readStoredHistory(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PROMPT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(-MAX_PROMPT_HISTORY);
  } catch {
    return [];
  }
}

function writeStoredHistory(entries: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PROMPT_HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(-MAX_PROMPT_HISTORY)));
  } catch {
    // ignore storage errors
  }
}

export function useComposerPromptHistory() {
  const entriesRef = useRef<string[] | null>(null);
  const indexRef = useRef<number>(-1);
  const savedDraftRef = useRef<string>('');

  const ensureEntries = useCallback(() => {
    if (entriesRef.current === null) {
      entriesRef.current = readStoredHistory();
    }
    return entriesRef.current;
  }, []);

  const recordPrompt = useCallback(
    (prompt: string) => {
      const next = pushPromptHistory(ensureEntries(), prompt);
      entriesRef.current = next;
      writeStoredHistory(next);
      indexRef.current = -1;
      savedDraftRef.current = '';
    },
    [ensureEntries],
  );

  const resetNavigation = useCallback(() => {
    indexRef.current = -1;
    savedDraftRef.current = '';
  }, []);

  const navigateHistory = useCallback(
    (direction: 'up' | 'down', currentDraft: string, caret: number): { changed: boolean; nextDraft: string } => {
      const isNavigating = indexRef.current !== -1;
      const beforeCaret = currentDraft.slice(0, caret);
      const afterCaret = currentDraft.slice(caret);
      const onFirstLine = !beforeCaret.includes('\n');
      const onLastLine = !afterCaret.includes('\n');

      if (direction === 'up' && !(currentDraft === '' || (isNavigating && onFirstLine))) {
        return { changed: false, nextDraft: currentDraft };
      }
      if (direction === 'down' && !(isNavigating && onLastLine)) {
        return { changed: false, nextDraft: currentDraft };
      }

      const res = stepPromptHistory(
        {
          entries: ensureEntries(),
          index: indexRef.current,
          savedDraft: savedDraftRef.current,
        },
        direction,
        currentDraft,
      );
      if (res.changed) {
        indexRef.current = res.nextIndex;
        savedDraftRef.current = res.nextSavedDraft;
      }
      return { changed: res.changed, nextDraft: res.nextDraft };
    },
    [ensureEntries],
  );

  return {
    recordPrompt,
    resetNavigation,
    navigateHistory,
  };
}
