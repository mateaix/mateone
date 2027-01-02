import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceDictationError = 'unsupported' | 'permission-denied' | 'no-speech' | 'error' | null;

interface SpeechRecognitionResultAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionResultAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function mapLocaleToSpeechLang(locale: string): string {
  switch (locale) {
    case 'zh-CN':
      return 'zh-CN';
    case 'ja':
      return 'ja-JP';
    case 'ko':
      return 'ko-KR';
    case 'es':
      return 'es-ES';
    default:
      return 'en-US';
  }
}

function isAsciiWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9]/.test(ch));
}

export function mergeDictationTranscript(
  draft: string,
  caret: number | null | undefined,
  transcript: string,
): { text: string; nextCaret: number } {
  const clean = transcript.trim();
  const safeCaret =
    typeof caret === 'number' && Number.isFinite(caret)
      ? Math.max(0, Math.min(draft.length, Math.floor(caret)))
      : draft.length;
  if (!clean) {
    return { text: draft, nextCaret: safeCaret };
  }
  const before = draft.slice(0, safeCaret);
  const after = draft.slice(safeCaret);
  const needLeadSpace =
    before.length > 0 &&
    !/\s$/.test(before) &&
    isAsciiWordChar(before[before.length - 1]) &&
    isAsciiWordChar(clean[0]);
  const needTrailSpace =
    after.length > 0 &&
    !/^\s/.test(after) &&
    isAsciiWordChar(clean[clean.length - 1]) &&
    isAsciiWordChar(after[0]);
  const inserted = `${needLeadSpace ? ' ' : ''}${clean}${needTrailSpace ? ' ' : ''}`;
  const text = `${before}${inserted}${after}`;
  return { text, nextCaret: before.length + (needLeadSpace ? 1 : 0) + clean.length };
}

export type VoiceComposerKeyAction = 'finalize-send' | 'cancel-dictation' | 'none';

export function resolveVoiceComposerKeyAction(
  e: {
    key: string;
    shiftKey?: boolean;
    metaKey?: boolean;
    ctrlKey?: boolean;
    isComposing?: boolean;
  },
  ctx: {
    recording: boolean;
    sendKeyMode: 'enter' | 'mod-enter';
  },
): VoiceComposerKeyAction {
  if (!ctx.recording || e.isComposing) return 'none';
  if (e.key === 'Escape') return 'cancel-dictation';
  if (e.key === 'Enter') {
    if (ctx.sendKeyMode === 'enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
      return 'finalize-send';
    }
    if (ctx.sendKeyMode === 'mod-enter' && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
      return 'finalize-send';
    }
  }
  return 'none';
}

export interface UseVoiceDictationOptions {
  lang: string;
  onFinalTranscript: (chunk: string) => void;
}

export function useVoiceDictation({ lang, onFinalTranscript }: UseVoiceDictationOptions) {
  const [supported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [recording, setRecording] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState<VoiceDictationError>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const interimTextRef = useRef('');
  const onFinalRef = useRef(onFinalTranscript);
  const clearErrorTimerRef = useRef<number | null>(null);

  useEffect(() => {
    onFinalRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  const scheduleClearError = useCallback(() => {
    if (clearErrorTimerRef.current !== null) {
      window.clearTimeout(clearErrorTimerRef.current);
    }
    clearErrorTimerRef.current = window.setTimeout(() => {
      setError(null);
      clearErrorTimerRef.current = null;
    }, 4000);
  }, []);

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {
        // ignore stop errors when already stopped
      }
    }
    interimTextRef.current = '';
    setRecording(false);
    setInterimText('');
  }, []);

  const cancel = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.abort();
      } catch {
        // ignore abort errors when already stopped
      }
    }
    interimTextRef.current = '';
    setRecording(false);
    setInterimText('');
  }, []);

  const flushInterimAndStop = useCallback((): string => {
    const pending = interimTextRef.current.trim();
    stop();
    return pending;
  }, [stop]);

  const start = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('unsupported');
      scheduleClearError();
      return;
    }
    stop();
    setError(null);
    setInterimText('');
    try {
      const rec = new Ctor();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const res = ev.results[i];
          const text = res?.[0]?.transcript ?? '';
          if (!text) continue;
          if (res.isFinal) {
            onFinalRef.current(text);
          } else {
            interim += text;
          }
        }
        const nextInterim = interim.trim();
        interimTextRef.current = nextInterim;
        setInterimText(nextInterim);
      };
      rec.onerror = (ev) => {
        const code = ev.error ?? '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setError('permission-denied');
        } else if (code === 'no-speech') {
          setError('no-speech');
        } else if (code === 'aborted') {
          return;
        } else {
          setError('error');
        }
        scheduleClearError();
      };
      rec.onend = () => {
        recognitionRef.current = null;
        interimTextRef.current = '';
        setRecording(false);
        setInterimText('');
      };
      recognitionRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      recognitionRef.current = null;
      setRecording(false);
      setError('error');
      scheduleClearError();
    }
  }, [lang, scheduleClearError, stop]);

  const toggle = useCallback(() => {
    if (recording) {
      stop();
    } else {
      start();
    }
  }, [recording, start, stop]);

  useEffect(() => {
    return () => {
      if (clearErrorTimerRef.current !== null) {
        window.clearTimeout(clearErrorTimerRef.current);
      }
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        try {
          rec.onresult = null;
          rec.onerror = null;
          rec.onend = null;
          rec.abort();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  return {
    supported,
    recording,
    interimText,
    error,
    start,
    stop,
    cancel,
    flushInterimAndStop,
    toggle,
    dismissError: () => setError(null),
  };
}
