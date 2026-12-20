import { useCallback, useEffect, useState } from 'react';

export function stripMarkdownForSpeech(markdown: string): string {
  if (!markdown) return '';
  return markdown
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_~|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveSpeechLang(locale: string): string {
  switch (locale) {
    case 'zh-CN':
      return 'zh-CN';
    case 'ja':
      return 'ja-JP';
    case 'es':
      return 'es-ES';
    case 'ko':
      return 'ko-KR';
    default:
      return 'en-US';
  }
}

export function useMessageReadAloud(locale: string) {
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const available =
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  const stop = useCallback(() => {
    if (!available) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore synthesis cancel errors
    }
    setSpeakingId(null);
  }, [available]);

  const toggleSpeak = useCallback(
    (messageId: string, markdownText: string) => {
      if (!available) return;
      if (speakingId === messageId) {
        stop();
        return;
      }
      const clean = stripMarkdownForSpeech(markdownText);
      if (!clean) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new window.SpeechSynthesisUtterance(clean);
        const targetLang = resolveSpeechLang(locale);
        utterance.lang = targetLang;
        const voices = window.speechSynthesis.getVoices?.() ?? [];
        const matched =
          voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ??
          voices.find((v) => v.lang.toLowerCase().startsWith(targetLang.slice(0, 2).toLowerCase()));
        if (matched) utterance.voice = matched;
        utterance.onend = () => {
          setSpeakingId((cur) => (cur === messageId ? null : cur));
        };
        utterance.onerror = () => {
          setSpeakingId((cur) => (cur === messageId ? null : cur));
        };
        setSpeakingId(messageId);
        window.speechSynthesis.speak(utterance);
      } catch {
        setSpeakingId(null);
      }
    },
    [available, locale, speakingId, stop],
  );

  useEffect(() => {
    return () => {
      if (available) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [available]);

  return {
    available,
    speakingId,
    toggleSpeak,
    stop,
  };
}
