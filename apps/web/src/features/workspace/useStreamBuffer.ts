import { useCallback, useEffect, useRef, useState } from 'react';
import type { LocalCliStatusEvent, LocalCliToolOutputDeltaEvent } from '../../lib/localRuntime';
import type { CliToolCallEvent, CliToolResultEvent } from './workspaceTurnExecutor';
import {
  appendToolOutputDelta,
  completeToolCall,
  upsertToolCall,
  type LiveToolItem,
} from './workspaceTypes';

export const STREAMING_SESSIONS_EVENT = 'mateone:streaming-sessions-changed';
export const INTERRUPTED_SESSIONS_EVENT = 'mateone:interrupted-sessions-changed';

const activeStreamingSet = new Set<string>();
const interruptedSessionsSet = new Set<string>();

function emitInterruptedChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(INTERRUPTED_SESSIONS_EVENT));
  }
}

export function isSessionInterrupted(sessionId: string | null): boolean {
  if (!sessionId) return false;
  return interruptedSessionsSet.has(sessionId);
}

export function markSessionInterrupted(sessionId: string | null): void {
  if (!sessionId) return;
  if (!interruptedSessionsSet.has(sessionId)) {
    interruptedSessionsSet.add(sessionId);
    emitInterruptedChange();
  }
}

export function clearSessionInterrupted(sessionId: string | null): void {
  if (!sessionId) return;
  if (interruptedSessionsSet.delete(sessionId)) {
    emitInterruptedChange();
  }
}

function syncGlobalStreamingIds(slots: Map<string, SessionStreamSlot>): void {
  const nextIds = new Set<string>();
  for (const [key, slot] of slots.entries()) {
    if (slot.streaming && !slot.stopping) {
      nextIds.add(key);
    }
  }
  let changed = nextIds.size !== activeStreamingSet.size;
  if (!changed) {
    for (const id of nextIds) {
      if (!activeStreamingSet.has(id)) {
        changed = true;
        break;
      }
    }
  }
  if (!changed) return;
  activeStreamingSet.clear();
  for (const id of nextIds) {
    activeStreamingSet.add(id);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(STREAMING_SESSIONS_EVENT));
  }
}

export function getActiveStreamingSessionIds(): string[] {
  return Array.from(activeStreamingSet);
}

export function clearActiveStreamingSession(sessionId: string | null): void {
  if (!sessionId) return;
  if (activeStreamingSet.delete(sessionId) && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(STREAMING_SESSIONS_EVENT));
  }
}

interface SessionStreamSlot {
  key: string;
  streaming: boolean;
  stopping: boolean;
  streamingCompanionName: string | null;
  optimisticUserText: string | null;
  streamBuffer: string;
  cliThinking: string;
  cliTools: LiveToolItem[];
  cliProcessNotes: string[];
  streamStatus: LocalCliStatusEvent | null;
  startedAt: number | null;
  pendingDelta: string;
  pendingThinking: string;
  pendingToolOutputs: Map<string, string>;
  rafId: number | null;
  stopFallbackTimerId: number | null;
  error: string | null;
  abortController: AbortController;
  activeCliTurnIdRef: { current: string | null };
  cliThinkingRef: { current: string };
}

export interface SessionStreamView {
  streaming: boolean;
  stopping: boolean;
  streamingCompanionName: string | null;
  optimisticUserText: string | null;
  streamBuffer: string;
  cliThinking: string;
  cliTools: LiveToolItem[];
  cliProcessNotes: string[];
  streamStatus: LocalCliStatusEvent | null;
  startedAt: number | null;
  error: string | null;
}

export function shouldAcceptStreamChunk(streaming: boolean, aborted: boolean): boolean {
  return streaming && !aborted;
}

export function appendThinkingChunk(existing: string, incoming: string): string {
  if (!incoming) return existing;
  if (!existing) return incoming;
  if (
    !/\s$/.test(existing) &&
    existing.endsWith('**') &&
    incoming.trimStart().startsWith('**')
  ) {
    return `${existing}\n\n${incoming.trimStart()}`;
  }
  return existing + incoming;
}

const EMPTY_STREAM_VIEW: SessionStreamView = {
  streaming: false,
  stopping: false,
  streamingCompanionName: null,
  optimisticUserText: null,
  streamBuffer: '',
  cliThinking: '',
  cliTools: [],
  cliProcessNotes: [],
  streamStatus: null,
  startedAt: null,
  error: null,
};

function snapshotSlot(slot: SessionStreamSlot): SessionStreamView {
  return {
    streaming: slot.streaming,
    stopping: slot.stopping,
    streamingCompanionName: slot.streamingCompanionName,
    optimisticUserText: slot.optimisticUserText,
    streamBuffer: slot.streamBuffer,
    cliThinking: slot.cliThinking,
    cliTools: slot.cliTools,
    cliProcessNotes: slot.cliProcessNotes,
    streamStatus: slot.streamStatus,
    startedAt: slot.startedAt,
    error: slot.error,
  };
}

export interface SessionStreamHandle {
  getKey: () => string;
  rebindSession: (realSessionId: string) => void;
  setCompanionName: (name: string | null) => void;
  setStatus: (ev: LocalCliStatusEvent | null) => void;
  clearOptimisticUserText: () => void;
  appendDelta: (delta: string) => void;
  appendThinking: (delta: string) => void;
  appendToolOutput: (ev: LocalCliToolOutputDeltaEvent) => void;
  upsertTool: (ev: CliToolCallEvent) => void;
  completeTool: (ev: CliToolResultEvent) => void;
  clearOutputForFallback: () => void;
  flush: () => void;
  setError: (err: string | null) => void;
  finish: () => void;
  abortController: AbortController;
  activeCliTurnIdRef: { current: string | null };
  cliThinkingRef: { current: string };
}

export function useStreamBuffer(viewSessionId: string | null) {
  const slotsRef = useRef<Map<string, SessionStreamSlot>>(new Map());
  const pendingNewKeyRef = useRef<string | null>(null);
  const [snapshots, setSnapshots] = useState<Record<string, SessionStreamView>>({});
  const [pendingViewKey, setPendingViewKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => performance.now());

  const publishSnapshots = useCallback(() => {
    const next: Record<string, SessionStreamView> = {};
    for (const [k, s] of slotsRef.current.entries()) {
      next[k] = snapshotSlot(s);
    }
    setSnapshots(next);
    syncGlobalStreamingIds(slotsRef.current);
  }, []);

  const flushSlot = useCallback(
    (key: string) => {
      const slot = slotsRef.current.get(key);
      if (!slot) return;
      slot.rafId = null;
      let mutated = false;
      if (slot.pendingDelta) {
        slot.streamBuffer += slot.pendingDelta;
        slot.pendingDelta = '';
        if (slot.streamStatus && slot.streamStatus.stage !== 'retrying') {
          slot.streamStatus = null;
        }
        mutated = true;
      }
      if (slot.pendingThinking) {
        slot.cliThinking = appendThinkingChunk(slot.cliThinking, slot.pendingThinking);
        slot.cliThinkingRef.current = slot.cliThinking;
        slot.pendingThinking = '';
        mutated = true;
      }
      if (slot.pendingToolOutputs.size > 0) {
        let nextTools = slot.cliTools;
        for (const [toolCallId, delta] of slot.pendingToolOutputs.entries()) {
          nextTools = appendToolOutputDelta(nextTools, { toolCallId, delta });
        }
        slot.pendingToolOutputs.clear();
        if (nextTools !== slot.cliTools) {
          slot.cliTools = nextTools;
          mutated = true;
        }
      }
      if (mutated) {
        publishSnapshots();
      }
    },
    [publishSnapshots],
  );

  const scheduleFlush = useCallback(
    (slot: SessionStreamSlot) => {
      if (slot.rafId != null) return;
      slot.rafId = window.requestAnimationFrame(() => flushSlot(slot.key));
    },
    [flushSlot],
  );

  const beginSessionStream = useCallback(
    (
      initialKey: string,
      userText: string | null,
      companionName: string | null,
    ): SessionStreamHandle => {
      const prev = slotsRef.current.get(initialKey);
      if (prev?.rafId != null) {
        window.cancelAnimationFrame(prev.rafId);
      }
      if (prev?.stopFallbackTimerId != null) {
        window.clearTimeout(prev.stopFallbackTimerId);
      }
      clearSessionInterrupted(initialKey);

      const abortController = new AbortController();
      const activeCliTurnIdRef = { current: null as string | null };
      const cliThinkingRef = { current: '' };

      const slot: SessionStreamSlot = {
        key: initialKey,
        streaming: true,
        stopping: false,
        streamingCompanionName: companionName,
        optimisticUserText: userText,
        streamBuffer: '',
        cliThinking: '',
        cliTools: [],
        cliProcessNotes: [],
        streamStatus: null,
        startedAt: performance.now(),
        pendingDelta: '',
        pendingThinking: '',
        pendingToolOutputs: new Map(),
        rafId: null,
        stopFallbackTimerId: null,
        error: null,
        abortController,
        activeCliTurnIdRef,
        cliThinkingRef,
      };
      slotsRef.current.set(initialKey, slot);
      if (initialKey.startsWith('__pending_')) {
        pendingNewKeyRef.current = initialKey;
        setPendingViewKey(initialKey);
      }
      publishSnapshots();

      const handle: SessionStreamHandle = {
        getKey: () => slot.key,
        rebindSession: (realSessionId: string) => {
          const oldKey = slot.key;
          if (oldKey === realSessionId) return;
          clearSessionInterrupted(oldKey);
          clearSessionInterrupted(realSessionId);
          slotsRef.current.delete(oldKey);
          slot.key = realSessionId;
          slotsRef.current.set(realSessionId, slot);
          if (pendingNewKeyRef.current === oldKey) {
            pendingNewKeyRef.current = null;
            setPendingViewKey(null);
          }
          publishSnapshots();
        },
        setCompanionName: (name: string | null) => {
          slot.streamingCompanionName = name;
          publishSnapshots();
        },
        setStatus: (ev: LocalCliStatusEvent | null) => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          if (!shouldAcceptStreamChunk(slot.streaming, slot.abortController.signal.aborted)) return;
          slot.streamStatus = ev;
          publishSnapshots();
        },
        clearOptimisticUserText: () => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          if (slot.optimisticUserText === null) return;
          slot.optimisticUserText = null;
          publishSnapshots();
        },
        appendDelta: (delta: string) => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          if (!delta || !shouldAcceptStreamChunk(slot.streaming, slot.abortController.signal.aborted)) return;
          slot.pendingDelta += delta;
          scheduleFlush(slot);
        },
        appendThinking: (delta: string) => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          if (!delta || !shouldAcceptStreamChunk(slot.streaming, slot.abortController.signal.aborted)) return;
          slot.pendingThinking += delta;
          scheduleFlush(slot);
        },
        appendToolOutput: (ev: LocalCliToolOutputDeltaEvent) => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          if (!ev.toolCallId || !ev.delta) return;
          if (!shouldAcceptStreamChunk(slot.streaming, slot.abortController.signal.aborted)) return;
          const prev = slot.pendingToolOutputs.get(ev.toolCallId) ?? '';
          const combined = prev + ev.delta;
          slot.pendingToolOutputs.set(
            ev.toolCallId,
            combined.length > 2048 ? combined.slice(combined.length - 2048) : combined,
          );
          scheduleFlush(slot);
        },
        upsertTool: (ev: CliToolCallEvent) => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          if (!shouldAcceptStreamChunk(slot.streaming, slot.abortController.signal.aborted)) return;
          const preToolNote = (slot.streamBuffer + slot.pendingDelta).trim();
          if (preToolNote) {
            if (slot.cliProcessNotes.length < 20) {
              slot.cliProcessNotes = [...slot.cliProcessNotes, preToolNote.slice(0, 2000)];
            }
            slot.streamBuffer = '';
            slot.pendingDelta = '';
            if (slot.rafId != null && !slot.pendingThinking) {
              window.cancelAnimationFrame(slot.rafId);
              slot.rafId = null;
            }
          }
          slot.cliTools = upsertToolCall(slot.cliTools, ev);
          publishSnapshots();
        },
        completeTool: (ev: CliToolResultEvent) => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          if (!shouldAcceptStreamChunk(slot.streaming, slot.abortController.signal.aborted)) return;
          slot.cliTools = completeToolCall(slot.cliTools, ev);
          publishSnapshots();
        },
        clearOutputForFallback: () => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          if (slot.rafId != null) {
            window.cancelAnimationFrame(slot.rafId);
            slot.rafId = null;
          }
          slot.pendingDelta = '';
          slot.pendingThinking = '';
          slot.pendingToolOutputs.clear();
          slot.streamStatus = null;
          slot.streamBuffer = '';
          slot.cliThinking = '';
          slot.cliThinkingRef.current = '';
          slot.cliTools = [];
          slot.cliProcessNotes = [];
          publishSnapshots();
        },
        flush: () => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          if (slot.rafId != null) {
            window.cancelAnimationFrame(slot.rafId);
            slot.rafId = null;
          }
          flushSlot(slot.key);
        },
        setError: (err: string | null) => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          slot.error = err;
          publishSnapshots();
        },
        finish: () => {
          if (slotsRef.current.get(slot.key) !== slot) return;
          if (slot.rafId != null) {
            window.cancelAnimationFrame(slot.rafId);
            slot.rafId = null;
          }
          if (slot.stopFallbackTimerId != null) {
            window.clearTimeout(slot.stopFallbackTimerId);
            slot.stopFallbackTimerId = null;
          }
          slot.pendingDelta = '';
          slot.pendingThinking = '';
          slot.pendingToolOutputs.clear();
          slot.streaming = false;
          slot.stopping = false;
          slot.streamStatus = null;
          slot.optimisticUserText = null;
          slot.streamBuffer = '';
          slot.cliThinking = '';
          slot.cliThinkingRef.current = '';
          slot.cliTools = [];
          slot.cliProcessNotes = [];
          slot.startedAt = null;
          slot.activeCliTurnIdRef.current = null;
          if (pendingNewKeyRef.current === slot.key) {
            pendingNewKeyRef.current = null;
            setPendingViewKey((cur) => (cur === slot.key ? null : cur));
          }
          publishSnapshots();
        },
        abortController,
        activeCliTurnIdRef,
        cliThinkingRef,
      };
      return handle;
    },
    [flushSlot, publishSnapshots, scheduleFlush],
  );

  const stopSessionStream = useCallback(
    (targetSessionId: string | null, cancelCli?: (turnId: string) => void) => {
      const lookupKey = targetSessionId ?? pendingNewKeyRef.current;
      if (!lookupKey) return;
      const slot = slotsRef.current.get(lookupKey);
      if (!slot || !slot.streaming || slot.stopping) return;
      slot.stopping = true;
      slot.streamStatus = null;
      if (slot.activeCliTurnIdRef.current) {
        cancelCli?.(slot.activeCliTurnIdRef.current);
      }
      markSessionInterrupted(lookupKey);
      if (targetSessionId && targetSessionId !== lookupKey) {
        markSessionInterrupted(targetSessionId);
      }
      slot.abortController.abort();
      if (slot.rafId != null) {
        window.cancelAnimationFrame(slot.rafId);
        slot.rafId = null;
      }
      slot.pendingDelta = '';
      slot.pendingThinking = '';
      slot.pendingToolOutputs.clear();
      if (slot.stopFallbackTimerId != null) {
        window.clearTimeout(slot.stopFallbackTimerId);
      }
      slot.stopFallbackTimerId = window.setTimeout(() => {
        if (slotsRef.current.get(slot.key) === slot && slot.stopping) {
          slot.streaming = false;
          slot.stopping = false;
          slot.stopFallbackTimerId = null;
          publishSnapshots();
        }
      }, 4000);
      publishSnapshots();
    },
    [publishSnapshots],
  );

  const setSessionError = useCallback(
    (targetSessionId: string | null, err: string | null) => {
      const lookupKey = targetSessionId ?? pendingNewKeyRef.current;
      if (!lookupKey) return;
      const slot = slotsRef.current.get(lookupKey);
      if (slot) {
        slot.error = err;
        publishSnapshots();
        return;
      }
      if (err) {
        slotsRef.current.set(lookupKey, {
          key: lookupKey,
          streaming: false,
          stopping: false,
          streamingCompanionName: null,
          optimisticUserText: null,
          streamBuffer: '',
          cliThinking: '',
          cliTools: [],
          cliProcessNotes: [],
          streamStatus: null,
          startedAt: null,
          pendingDelta: '',
          pendingThinking: '',
          pendingToolOutputs: new Map(),
          rafId: null,
          stopFallbackTimerId: null,
          error: err,
          abortController: new AbortController(),
          activeCliTurnIdRef: { current: null },
          cliThinkingRef: { current: '' },
        });
        publishSnapshots();
      }
    },
    [publishSnapshots],
  );

  const clearPendingNewSessionView = useCallback(() => {
    pendingNewKeyRef.current = null;
    setPendingViewKey(null);
  }, []);

  const anyStreaming = Object.values(snapshots).some((s) => s.streaming);

  useEffect(() => {
    if (!anyStreaming) return;
    setNowMs(performance.now());
    const timer = window.setInterval(() => {
      setNowMs(performance.now());
    }, 200);
    return () => window.clearInterval(timer);
  }, [anyStreaming]);

  useEffect(() => {
    return () => {
      for (const slot of slotsRef.current.values()) {
        if (slot.rafId != null) {
          window.cancelAnimationFrame(slot.rafId);
        }
        if (slot.stopFallbackTimerId != null) {
          window.clearTimeout(slot.stopFallbackTimerId);
        }
      }
      if (activeStreamingSet.size > 0) {
        activeStreamingSet.clear();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event(STREAMING_SESSIONS_EVENT));
        }
      }
    };
  }, []);

  const lookupKey = viewSessionId ?? pendingViewKey;
  const activeView = (lookupKey ? snapshots[lookupKey] : undefined) ?? EMPTY_STREAM_VIEW;
  const streamElapsedSec =
    activeView.streaming && activeView.startedAt != null
      ? Math.max(0, (nowMs - activeView.startedAt) / 1000)
      : 0;

  return {
    streaming: activeView.streaming,
    stopping: activeView.stopping,
    streamingCompanionName: activeView.streamingCompanionName,
    optimisticUserText: activeView.optimisticUserText,
    streamBuffer: activeView.streamBuffer,
    cliThinking: activeView.cliThinking,
    cliTools: activeView.cliTools,
    cliProcessNotes: activeView.cliProcessNotes,
    streamStatus: activeView.streamStatus,
    streamElapsedSec,
    chatError: activeView.error,
    beginSessionStream,
    stopSessionStream,
    setSessionError,
    clearPendingNewSessionView,
  };
}
