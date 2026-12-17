import { useEffect, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Quote } from 'lucide-react';
import { useI18n } from '../../i18n';

interface QuoteAnchor {
  text: string;
  x: number;
  y: number;
  above: boolean;
}

export function SelectionQuotePopover({
  containerRef,
  onQuoteSelection,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  isZh?: boolean;
  onQuoteSelection: (text: string) => void;
}) {
  const { t } = useI18n();
  const [anchor, setAnchor] = useState<QuoteAnchor | null>(null);

  useEffect(() => {
    const updateFromSelection = () => {
      const container = containerRef.current;
      const sel = window.getSelection();
      if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setAnchor(null);
        return;
      }
      const rawText = sel.toString().trim();
      if (rawText.length < 2) {
        setAnchor(null);
        return;
      }
      const range = sel.getRangeAt(0);
      const ancestor = range.commonAncestorContainer;
      const el = ancestor instanceof Element ? ancestor : ancestor.parentElement;
      if (!el || !container.contains(el) || !el.closest('[data-selection-quote-body]')) {
        setAnchor(null);
        return;
      }
      const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
      if (rects.length === 0) {
        setAnchor(null);
        return;
      }
      const lastRect = rects[rects.length - 1];
      const above = lastRect.top > 72;
      const x = Math.min(Math.max(lastRect.right, 90), window.innerWidth - 90);
      const y = above ? lastRect.top - 8 : lastRect.bottom + 8;
      setAnchor({ text: rawText.slice(0, 1400), x, y, above });
    };

    const handleClearOnScroll = () => setAnchor(null);
    const containerEl = containerRef.current;

    document.addEventListener('mouseup', updateFromSelection);
    document.addEventListener('keyup', updateFromSelection);
    containerEl?.addEventListener('scroll', handleClearOnScroll, { passive: true });
    return () => {
      document.removeEventListener('mouseup', updateFromSelection);
      document.removeEventListener('keyup', updateFromSelection);
      containerEl?.removeEventListener('scroll', handleClearOnScroll);
    };
  }, [containerRef]);

  if (!anchor) return null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        left: `${anchor.x}px`,
        top: `${anchor.y}px`,
        transform: anchor.above ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
        zIndex: 60,
      }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        onClick={() => {
          onQuoteSelection(anchor.text);
          window.getSelection()?.removeAllRanges();
          setAnchor(null);
        }}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium shadow-lg transition-transform hover:scale-[1.02]"
        style={{
          backgroundColor: 'var(--mo-send-bg)',
          color: 'var(--mo-send-fg)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <Quote className="h-3 w-3" />
        <span>{t('quotePopover.action')}</span>
      </button>
    </div>,
    document.body,
  );
}
