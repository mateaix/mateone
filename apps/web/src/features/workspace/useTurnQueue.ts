import { useCallback, useEffect, useRef, useState } from 'react';
import type { AttachedContextChip } from './composerPalette';

export interface QueuedTurnEntry {
  id: string;
  text: string;
  chips: AttachedContextChip[];
  quotedText: string | null;
  createdAt: number;
}

export function useTurnQueue(params: {
  sessionId: string | null;
  streaming: boolean;
  onAbortActiveStream: () => void;
  onDispatchTurn: (entry: QueuedTurnEntry) => Promise<void> | void;
}) {
  const { sessionId, streaming, onAbortActiveStream, onDispatchTurn } = params;
  const [queue, setQueue] = useState<QueuedTurnEntry[]>([]);
  const [queueHeld, setQueueHeld] = useState(false);
  const dispatchingRef = useRef(false);
  const onDispatchRef = useRef(onDispatchTurn);
  onDispatchRef.current = onDispatchTurn;

  useEffect(() => {
    setQueue([]);
    setQueueHeld(false);
    dispatchingRef.current = false;
  }, [sessionId]);

  const enqueueTurn = useCallback(
    (entry: Omit<QueuedTurnEntry, 'id' | 'createdAt'>) => {
      const cleanText = entry.text.trim();
      if (!cleanText && entry.chips.length === 0) return;
      const item: QueuedTurnEntry = {
        id: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        text: cleanText,
        chips: entry.chips,
        quotedText: entry.quotedText,
        createdAt: Date.now(),
      };
      setQueue((prev) => [...prev.slice(0, 7), item]);
    },
    [],
  );

  const removeQueuedTurn = useCallback((id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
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
      }
      return found;
    },
    [queue],
  );

  const steerQueuedTurn = useCallback(
    (id: string) => {
      setQueue((prev) => {
        const idx = prev.findIndex((item) => item.id === id);
        if (idx <= 0) return prev;
        const copy = [...prev];
        const [item] = copy.splice(idx, 1);
        return [item, ...copy];
      });
      setQueueHeld(false);
      onAbortActiveStream();
    },
    [onAbortActiveStream],
  );

  const clearQueue = useCallback(() => {
    setQueue([]);
  }, []);

  useEffect(() => {
    if (streaming || queueHeld || dispatchingRef.current || queue.length === 0) {
      return;
    }
    const [next, ...rest] = queue;
    if (!next) return;
    dispatchingRef.current = true;
    setQueue(rest);
    Promise.resolve(onDispatchRef.current(next)).finally(() => {
      dispatchingRef.current = false;
    });
  }, [streaming, queueHeld, queue]);

  return {
    queue,
    queueHeld,
    setQueueHeld,
    enqueueTurn,
    removeQueuedTurn,
    moveQueuedTurn,
    editQueuedTurn,
    steerQueuedTurn,
    clearQueue,
  };
}
