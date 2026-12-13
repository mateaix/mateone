import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveToolItem } from './workspaceTypes';

export function useStreamBuffer() {
  const [streaming, setStreaming] = useState(false);
  const [streamingCompanionName, setStreamingCompanionName] = useState<string | null>(null);
  const [optimisticUserText, setOptimisticUserText] = useState<string | null>(null);
  const [streamBuffer, setStreamBuffer] = useState('');
  const [cliThinking, setCliThinking] = useState('');
  const [cliTools, setCliTools] = useState<LiveToolItem[]>([]);
  const [streamElapsedSec, setStreamElapsedSec] = useState(0);

  const streamRafRef = useRef<number | null>(null);
  const pendingDeltaRef = useRef('');
  const pendingThinkingRef = useRef('');
  const streamBufferRef = useRef('');
  const cliThinkingRef = useRef('');

  const flushPendingStream = useCallback(() => {
    streamRafRef.current = null;
    if (pendingDeltaRef.current) {
      streamBufferRef.current += pendingDeltaRef.current;
      pendingDeltaRef.current = '';
      setStreamBuffer(streamBufferRef.current);
    }
    if (pendingThinkingRef.current) {
      cliThinkingRef.current += pendingThinkingRef.current;
      pendingThinkingRef.current = '';
      setCliThinking(cliThinkingRef.current);
    }
  }, []);

  const scheduleStreamFlush = useCallback(() => {
    if (streamRafRef.current != null) return;
    streamRafRef.current = window.requestAnimationFrame(flushPendingStream);
  }, [flushPendingStream]);

  const appendStreamDelta = useCallback(
    (delta: string) => {
      if (!delta) return;
      pendingDeltaRef.current += delta;
      scheduleStreamFlush();
    },
    [scheduleStreamFlush],
  );

  const appendThinkingDelta = useCallback(
    (delta: string) => {
      if (!delta) return;
      pendingThinkingRef.current += delta;
      scheduleStreamFlush();
    },
    [scheduleStreamFlush],
  );

  const resetStreamingState = useCallback(() => {
    if (streamRafRef.current != null) {
      window.cancelAnimationFrame(streamRafRef.current);
      streamRafRef.current = null;
    }
    pendingDeltaRef.current = '';
    pendingThinkingRef.current = '';
    streamBufferRef.current = '';
    cliThinkingRef.current = '';
    setStreaming(false);
    setOptimisticUserText(null);
    setStreamBuffer('');
    setCliThinking('');
    setCliTools([]);
    setStreamElapsedSec(0);
  }, []);

  const beginStreamTurn = useCallback(
    (userText: string | null, companionName: string | null) => {
      streamBufferRef.current = '';
      cliThinkingRef.current = '';
      pendingDeltaRef.current = '';
      pendingThinkingRef.current = '';
      setOptimisticUserText(userText);
      setStreamingCompanionName(companionName);
      setStreaming(true);
      setStreamBuffer('');
      setCliThinking('');
      setCliTools([]);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (streamRafRef.current != null) {
        window.cancelAnimationFrame(streamRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!streaming) {
      setStreamElapsedSec(0);
      return;
    }
    const startedAt = performance.now();
    setStreamElapsedSec(0);
    const timer = window.setInterval(() => {
      setStreamElapsedSec((performance.now() - startedAt) / 1000);
    }, 200);
    return () => window.clearInterval(timer);
  }, [streaming]);

  return {
    streaming,
    setStreaming,
    streamingCompanionName,
    setStreamingCompanionName,
    optimisticUserText,
    setOptimisticUserText,
    streamBuffer,
    cliThinking,
    cliTools,
    setCliTools,
    streamElapsedSec,
    cliThinkingRef,
    flushPendingStream,
    appendStreamDelta,
    appendThinkingDelta,
    resetStreamingState,
    beginStreamTurn,
  };
}
