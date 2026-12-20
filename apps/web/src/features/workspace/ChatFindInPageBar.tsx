import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  applyChatFindHighlights,
  collectContainerTextRanges,
  scrollRangeToCenter,
} from './chatFindInPage';

export interface ChatFindInPageBarProps {
  containerRef: RefObject<HTMLDivElement | null>;
  contentSignature: string | number;
}

export function ChatFindInPageBar({ containerRef, contentSignature }: ChatFindInPageBarProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [matchCount, setMatchCount] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rangesRef = useRef<Range[]>([]);
  const cleanupRef = useRef<(() => void) | null>(null);

  const clearHighlights = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    rangesRef.current = [];
  }, []);

  const closeBar = useCallback(() => {
    setOpen(false);
    clearHighlights();
    setMatchCount(0);
    setActiveIndex(0);
  }, [clearHighlights]);

  const openAndFocus = useCallback(() => {
    setOpen(true);
    setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && !e.shiftKey && !e.altKey) {
        if (!containerRef.current) return;
        if (document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        openAndFocus();
      }
    };
    const onCustomOpen = () => {
      if (!containerRef.current) return;
      openAndFocus();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mateone:open-chat-find', onCustomOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mateone:open-chat-find', onCustomOpen);
    };
  }, [containerRef, openAndFocus]);

  useEffect(() => {
    if (!open || !containerRef.current) {
      clearHighlights();
      setMatchCount(0);
      return;
    }
    const timer = window.setTimeout(() => {
      const container = containerRef.current;
      if (!container) return;
      const trimmed = query.trim();
      if (!trimmed) {
        clearHighlights();
        setMatchCount(0);
        setActiveIndex(0);
        return;
      }
      const ranges = collectContainerTextRanges(container, trimmed);
      rangesRef.current = ranges;
      setMatchCount(ranges.length);
      setActiveIndex((prev) => {
        const nextIdx = ranges.length === 0 ? 0 : Math.min(prev, ranges.length - 1);
        cleanupRef.current?.();
        cleanupRef.current = applyChatFindHighlights(ranges, nextIdx);
        return nextIdx;
      });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [open, query, contentSignature, containerRef, clearHighlights]);

  useEffect(() => {
    if (!open || rangesRef.current.length === 0) return;
    const clamped = Math.min(Math.max(0, activeIndex), rangesRef.current.length - 1);
    cleanupRef.current?.();
    cleanupRef.current = applyChatFindHighlights(rangesRef.current, clamped);
    const target = rangesRef.current[clamped];
    if (target) scrollRangeToCenter(target);
  }, [activeIndex, open]);

  useEffect(() => {
    return () => clearHighlights();
  }, [clearHighlights]);

  if (!open) return null;

  const stepMatch = (delta: number) => {
    const len = rangesRef.current.length;
    if (len === 0) return;
    setActiveIndex((i) => (i + delta + len) % len);
  };

  return (
    <div
      data-find-bar="1"
      className="mo-popover-panel sticky top-3 z-30 ml-auto mr-3 mb-[-44px] flex w-fit max-w-[calc(100%-24px)] items-center gap-1 rounded-xl border px-2 py-1.5 shadow-lg"
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-composer-border)',
        color: 'var(--mo-fg-primary)',
      }}
    >
      <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            closeBar();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            stepMatch(e.shiftKey ? -1 : 1);
          }
        }}
        placeholder={t('chat.findPlaceholder')}
        className="w-40 bg-transparent text-xs outline-none sm:w-52"
      />
      <span
        className="min-w-[46px] shrink-0 text-right font-mono text-[10px] tabular-nums"
        style={{ color: matchCount === 0 && query.trim() ? 'var(--mo-status-error)' : 'var(--mo-fg-muted)' }}
      >
        {query.trim()
          ? matchCount > 0
            ? `${activeIndex + 1} / ${matchCount}`
            : t('chat.findNoMatches')
          : ''}
      </span>
      <button
        type="button"
        onClick={() => stepMatch(-1)}
        disabled={matchCount === 0}
        aria-label={t('chat.findPrev')}
        title={t('chat.findPrev')}
        className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md disabled:cursor-not-allowed disabled:opacity-40"
        style={{ color: 'var(--mo-fg-secondary)' }}
      >
        <ChevronUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => stepMatch(1)}
        disabled={matchCount === 0}
        aria-label={t('chat.findNext')}
        title={t('chat.findNext')}
        className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md disabled:cursor-not-allowed disabled:opacity-40"
        style={{ color: 'var(--mo-fg-secondary)' }}
      >
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={closeBar}
        aria-label="Close find"
        className="mo-hover inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md"
        style={{ color: 'var(--mo-fg-muted)' }}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
