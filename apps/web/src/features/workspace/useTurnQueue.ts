import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AttachedContextChip } from './composerPalette';
import { COMPOSER_STEER_EVENT } from './composerDeliveryPrefs';

export interface QueuedTurnEntry {
  id: string;
  text: string;
  chips: AttachedContextChip[];
  quotedText: string | null;
  createdAt: number;
}

export interface SessionQueueBucket {
  entries: QueuedTurnEntry[];
  held: boolean;
  updatedAt: number;
}

export const TURN_QUEUE_STORAGE_KEY = 'mateone.turnQueue.v1';
const MAX_STORED_SESSIONS = 24;
const MAX_ENTRIES_PER_SESSION = 8;

function resolveQueueBucketKey(sessionId: string | null | undefined): string {
  const clean = typeof sessionId === 'string' ? sessionId.trim() : '';
  return clean || '__new__';
}

function sanitizeStoredEntries(raw: unknown): QueuedTurnEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: QueuedTurnEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const text = typeof obj.text === 'string' ? obj.text : '';
    const chips = Array.isArray(obj.chips) ? (obj.chips as AttachedContextChip[]) : [];
    const quotedText = typeof obj.quotedText === 'string' ? obj.quotedText : null;
    if (!text.trim() && chips.length === 0 && !quotedText?.trim()) continue;
    out.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id
          : `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      text,
      chips,
      quotedText,
      createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
    });
    if (out.length >= MAX_ENTRIES_PER_SESSION) break;
  }
  return out;
}

function readAllQueueBuckets(): Record<string, SessionQueueBucket> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(TURN_QUEUE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, SessionQueueBucket> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || typeof v !== 'object') continue;
      const b = v as Record<string, unknown>;
      const entries = sanitizeStoredEntries(b.entries);
      if (entries.length === 0 && !b.held) continue;
      result[k] = {
        entries,
        held: Boolean(b.held),
        updatedAt: typeof b.updatedAt === 'number' ? b.updatedAt : Date.now(),
      };
    }
    return result;
  } catch {
    return {};
  }
}

function persistAllQueueBuckets(map: Record<string, SessionQueueBucket>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const sorted = Object.entries(map)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, MAX_STORED_SESSIONS);
    const trimmed = Object.fromEntries(sorted);
    localStorage.setItem(TURN_QUEUE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function readSessionQueueBucket(sessionId: string | null | undefined): SessionQueueBucket {
  const key = resolveQueueBucketKey(sessionId);
  const map = readAllQueueBuckets();
  return map[key] ?? { entries: [], held: false, updatedAt: 0 };
}

export function writeSessionQueueBucket(
  sessionId: string | null | undefined,
  bucket: { entries: QueuedTurnEntry[]; held: boolean },
): void {
  const key = resolveQueueBucketKey(sessionId);
  const map = readAllQueueBuckets();
  const entries = sanitizeStoredEntries(bucket.entries);
  if (entries.length === 0 && !bucket.held) {
    delete map[key];
  } else {
    map[key] = {
      entries,
      held: Boolean(bucket.held),
      updatedAt: Date.now(),
    };
  }
  persistAllQueueBuckets(map);
}

export function clearSessionQueueBucket(sessionId: string | null | undefined): void {
  const key = resolveQueueBucketKey(sessionId);
  const map = readAllQueueBuckets();
  if (key in map) {
    delete map[key];
    persistAllQueueBuckets(map);
  }
}

export function migrateSessionQueueBucket(
  fromSessionId: string | null | undefined,
  toSessionId: string,
): void {
  const fromKey = resolveQueueBucketKey(fromSessionId);
  const toKey = resolveQueueBucketKey(toSessionId);
  if (fromKey === toKey || !toSessionId.trim()) return;
  const map = readAllQueueBuckets();
  const source = map[fromKey];
  if (!source || (source.entries.length === 0 && !source.held)) return;
  const existing = map[toKey];
  const mergedEntries = [...source.entries, ...(existing?.entries ?? [])].slice(
    0,
    MAX_ENTRIES_PER_SESSION,
  );
  map[toKey] = {
    entries: mergedEntries,
    held: Boolean(source.held || existing?.held),
    updatedAt: Date.now(),
  };
  delete map[fromKey];
  persistAllQueueBuckets(map);
}

function combineQueuedTurns(a: QueuedTurnEntry, b: QueuedTurnEntry): QueuedTurnEntry {
  const seenChipKeys = new Set(a.chips.map((c) => c.key));
  const mergedChips = [...a.chips, ...b.chips.filter((c) => !seenChipKeys.has(c.key))];
  const mergedText = [a.text.trim(), b.text.trim()].filter(Boolean).join('\n\n');
  let mergedQuote: string | null = a.quotedText ?? b.quotedText;
  if (a.quotedText && b.quotedText && a.quotedText !== b.quotedText) {
    mergedQuote = `${a.quotedText}\n---\n${b.quotedText}`;
  }
  return {
    id: a.id,
    text: mergedText,
    chips: mergedChips,
    quotedText: mergedQuote,
    createdAt: a.createdAt,
  };
}

export function requeueFailedTurn(
  currentQueue: QueuedTurnEntry[],
  failedEntry: QueuedTurnEntry,
): QueuedTurnEntry[] {
  const withoutDup = currentQueue.filter((item) => item.id !== failedEntry.id);
  return [failedEntry, ...withoutDup].slice(0, MAX_ENTRIES_PER_SESSION);
}

export function detectListContinuationIndent(line: string): number {
  const match = /^(\s*)([-+*]|\d+[.)])(\s+)/.exec(line);
  return match ? match[0].length : 0;
}

export function normalizeEditedQueuedText(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n').map((line) => line.replace(/[ \t]+$/, ''));
  let minIndent = Infinity;
  for (const line of lines) {
    if (!line.trim()) continue;
    const match = /^ +/.exec(line);
    const width = match ? match[0].length : 0;
    minIndent = Math.min(minIndent, width);
  }
  const dedented =
    !Number.isFinite(minIndent) || minIndent < 2
      ? lines
      : lines.map((line) => (!line.trim() ? '' : line.slice(minIndent)));

  if (dedented.length >= 2) {
    const listPrefixWidth = detectListContinuationIndent(dedented[0]);
    if (listPrefixWidth >= 2) {
      const prefixSpaces = ' '.repeat(listPrefixWidth);
      const nonEmptyTail = dedented.slice(1).filter((line) => line.trim().length > 0);
      if (nonEmptyTail.length > 0) {
        const hasPeerRootListMarker = nonEmptyTail.some(
          (line) => detectListContinuationIndent(line) > 0 && !line.startsWith(' '),
        );
        const allTailAreListItems = nonEmptyTail.every(
          (line) => detectListContinuationIndent(line) > 0,
        );
        if (!hasPeerRootListMarker && !allTailAreListItems) {
          const stripped = dedented.map((line, idx) => {
            if (idx === 0 || !line.trim()) return line;
            return line.startsWith(prefixSpaces) ? line.slice(listPrefixWidth) : line;
          });
          return stripped.join('\n').trim();
        }
      }
    }
  }

  return dedented.join('\n').trim();
}

export function planQueuedTurnEdit(params: {
  currentDraft: string;
  currentChips: AttachedContextChip[];
  currentQuote: string | null;
  restored: QueuedTurnEntry;
}): {
  nextDraft: string;
  nextChips: AttachedContextChip[];
  nextQuote: string | null;
  stashCurrentEntry: Omit<QueuedTurnEntry, 'id' | 'createdAt'> | null;
} {
  const { currentDraft, currentChips, currentQuote, restored } = params;
  const hasCurrent =
    Boolean(currentDraft.trim()) ||
    currentChips.length > 0 ||
    Boolean(currentQuote?.trim());
  return {
    nextDraft: normalizeEditedQueuedText(restored.text),
    nextChips: restored.chips,
    nextQuote: restored.quotedText,
    stashCurrentEntry: hasCurrent
      ? {
          text: currentDraft.trim(),
          chips: currentChips,
          quotedText: currentQuote,
        }
      : null,
  };
}

export function useTurnQueue(params: {
  sessionId: string | null;
  streaming: boolean;
  onAbortActiveStream: () => void;
  onDispatchTurn: (entry: QueuedTurnEntry) => Promise<boolean | void> | boolean | void;
  onDispatchFailed?: (entry: QueuedTurnEntry, reason?: string) => void;
}) {
  const { sessionId, streaming, onAbortActiveStream, onDispatchTurn, onDispatchFailed } = params;
  const activeBucketKey = resolveQueueBucketKey(sessionId);
  const initialBucket = readSessionQueueBucket(sessionId);
  const [queue, setQueue] = useState<QueuedTurnEntry[]>(initialBucket.entries);
  const [queueHeld, setQueueHeld] = useState<boolean>(initialBucket.held);
  const [steeringIds, setSteeringIds] = useState<string[]>([]);
  const dispatchingRef = useRef(false);
  const activeSessionIdRef = useRef<string | null>(sessionId);
  const loadedKeyRef = useRef<string>(activeBucketKey);
  const onDispatchRef = useRef(onDispatchTurn);
  onDispatchRef.current = onDispatchTurn;
  const onDispatchFailedRef = useRef(onDispatchFailed);
  onDispatchFailedRef.current = onDispatchFailed;

  // Restore persisted queue bucket on session switch instead of discarding queued turns
  useEffect(() => {
    activeSessionIdRef.current = sessionId;
    loadedKeyRef.current = activeBucketKey;
    dispatchingRef.current = false;
    const restored = readSessionQueueBucket(sessionId);
    setQueue(restored.entries);
    setQueueHeld(restored.held);
    setSteeringIds([]);
  }, [sessionId, activeBucketKey]);

  // Persist current session queue bucket whenever queue or held flag mutates
  useEffect(() => {
    if (loadedKeyRef.current !== activeBucketKey) return;
    writeSessionQueueBucket(sessionId, { entries: queue, held: queueHeld });
  }, [sessionId, activeBucketKey, queue, queueHeld]);

  const enqueueTurn = useCallback(
    (entry: Omit<QueuedTurnEntry, 'id' | 'createdAt'>) => {
      const cleanText = entry.text.trim();
      if (!cleanText && entry.chips.length === 0 && !entry.quotedText?.trim()) return;
      const item: QueuedTurnEntry = {
        id: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        text: cleanText,
        chips: entry.chips,
        quotedText: entry.quotedText,
        createdAt: Date.now(),
      };
      setQueue((prev) => [...prev.slice(0, MAX_ENTRIES_PER_SESSION - 1), item]);
    },
    [],
  );

  const removeQueuedTurn = useCallback((id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
    setSteeringIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : prev));
  }, []);

  const moveQueuedTurn = useCallback((id: string, delta: -1 | 1) => {
    setQueue((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      if (idx < 0) return prev;
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }, []);

  const editQueuedTurn = useCallback(
    (id: string): QueuedTurnEntry | null => {
      const found = queue.find((item) => item.id === id) ?? null;
      if (found) {
        setQueue((prev) => prev.filter((item) => item.id !== id));
        setSteeringIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : prev));
      }
      return found;
    },
    [queue],
  );

  const steerQueuedTurn = useCallback(
    (id: string): 'steered' | 'dispatched' | 'empty' => {
      if (activeSessionIdRef.current !== sessionId) return 'empty';
      const targetExists = queue.some((item) => item.id === id);
      if (!targetExists) return 'empty';
      setQueue((prev) => {
        const idx = prev.findIndex((item) => item.id === id);
        if (idx <= 0) return prev;
        const copy = [...prev];
        const [item] = copy.splice(idx, 1);
        return [item, ...copy];
      });
      setQueueHeld(false);
      if (streaming) {
        setSteeringIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
        onAbortActiveStream();
        return 'steered';
      }
      return 'dispatched';
    },
    [queue, sessionId, streaming, onAbortActiveStream],
  );

  const enqueueAndSteerTurn = useCallback(
    (entry: Omit<QueuedTurnEntry, 'id' | 'createdAt'>) => {
      const cleanText = entry.text.trim();
      if (!cleanText && entry.chips.length === 0 && !entry.quotedText?.trim()) return;
      const item: QueuedTurnEntry = {
        id: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        text: cleanText,
        chips: entry.chips,
        quotedText: entry.quotedText,
        createdAt: Date.now(),
      };
      setQueue((prev) => [item, ...prev.slice(0, MAX_ENTRIES_PER_SESSION - 1)]);
      setQueueHeld(false);
      if (streaming) {
        setSteeringIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
        onAbortActiveStream();
      }
    },
    [streaming, onAbortActiveStream],
  );

  useEffect(() => {
    const onSteerNow = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          text?: string;
          chips?: AttachedContextChip[];
          quotedText?: string | null;
        }>
      ).detail;
      if (!detail) return;
      enqueueAndSteerTurn({
        text: detail.text ?? '',
        chips: Array.isArray(detail.chips) ? detail.chips : [],
        quotedText: detail.quotedText ?? null,
      });
    };
    window.addEventListener(COMPOSER_STEER_EVENT, onSteerNow);
    return () => window.removeEventListener(COMPOSER_STEER_EVENT, onSteerNow);
  }, [enqueueAndSteerTurn]);

  const clearQueue = useCallback(() => {
    setQueue([]);
    setSteeringIds([]);
    clearSessionQueueBucket(sessionId);
  }, [sessionId]);

  const mergeQueuedTurnWithNext = useCallback((id: string) => {
    setQueue((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      if (idx < 0 || idx >= prev.length - 1) return prev;
      const copy = [...prev];
      const combined = combineQueuedTurns(copy[idx], copy[idx + 1]);
      copy.splice(idx, 2, combined);
      return copy;
    });
  }, []);

  const mergeAllQueuedTurns = useCallback(() => {
    setQueue((prev) => {
      if (prev.length < 2) return prev;
      return [prev.slice(1).reduce((acc, item) => combineQueuedTurns(acc, item), prev[0])];
    });
  }, []);

  useEffect(() => {
    if (
      streaming ||
      queueHeld ||
      dispatchingRef.current ||
      queue.length === 0 ||
      activeSessionIdRef.current !== sessionId
    ) {
      return;
    }
    const [next, ...rest] = queue;
    if (!next) return;
    const dispatchForSessionId = sessionId;
    dispatchingRef.current = true;
    setQueue(rest);
    setSteeringIds((prev) => (prev.includes(next.id) ? prev.filter((item) => item !== next.id) : prev));
    writeSessionQueueBucket(dispatchForSessionId, { entries: rest, held: queueHeld });
    const handlePreDispatchFailure = (reason?: string) => {
      if (activeSessionIdRef.current === dispatchForSessionId) {
        setQueue((prev) => {
          const restored = requeueFailedTurn(prev, next);
          writeSessionQueueBucket(dispatchForSessionId, { entries: restored, held: true });
          return restored;
        });
        setQueueHeld(true);
        onDispatchFailedRef.current?.(next, reason);
      } else {
        const persisted = readSessionQueueBucket(dispatchForSessionId);
        writeSessionQueueBucket(dispatchForSessionId, {
          entries: requeueFailedTurn(persisted.entries, next),
          held: true,
        });
      }
    };
    Promise.resolve()
      .then(() => onDispatchRef.current(next))
      .then((result) => {
        if (result === false) {
          handlePreDispatchFailure();
        }
      })
      .catch((err) => {
        handlePreDispatchFailure(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (activeSessionIdRef.current === dispatchForSessionId) {
          dispatchingRef.current = false;
        }
      });
  }, [sessionId, streaming, queueHeld, queue]);

  const steeringIdSet = useMemo(() => new Set(steeringIds), [steeringIds]);

  return {
    queue,
    queueHeld,
    steeringIds: steeringIdSet,
    setQueueHeld,
    enqueueTurn,
    removeQueuedTurn,
    moveQueuedTurn,
    editQueuedTurn,
    steerQueuedTurn,
    enqueueAndSteerTurn,
    mergeQueuedTurnWithNext,
    mergeAllQueuedTurns,
    clearQueue,
  };
}
