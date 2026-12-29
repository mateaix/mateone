import { useCallback, useEffect, useRef, useState } from 'react';

export interface VirtualRowsResult {
  containerRef: React.RefObject<HTMLDivElement | null>;
  totalHeight: number;
  startIndex: number;
  endIndex: number;
  offsetY: number;
  viewportWidth: number;
  onScroll: () => void;
  scrollToIndex: (index: number, align?: 'start' | 'center') => void;
}

/**
 * Lightweight zero-dependency GPU-composited virtualizer for fixed-height rows.
 * Uses `requestAnimationFrame` scroll throttling and `translate3d` layer promotion.
 */
export function useVirtualRows(
  itemCount: number,
  rowHeight: number,
  overscan = 20,
): VirtualRowsResult {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [viewport, setViewport] = useState({ scrollTop: 0, height: 600, width: 800 });

  const syncViewport = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    setViewport((prev) => {
      const nextTop = el.scrollTop;
      const nextHeight = el.clientHeight || prev.height;
      const nextWidth = el.clientWidth || prev.width;
      if (prev.scrollTop === nextTop && prev.height === nextHeight && prev.width === nextWidth) {
        return prev;
      }
      return { scrollTop: nextTop, height: nextHeight, width: nextWidth };
    });
  }, []);

  useEffect(() => {
    syncViewport();
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncViewport());
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [syncViewport, itemCount]);

  const onScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      syncViewport();
    });
  }, [syncViewport]);

  const scrollToIndex = useCallback(
    (index: number, align: 'start' | 'center' = 'center') => {
      const el = containerRef.current;
      if (!el || itemCount === 0) return;
      const clamped = Math.max(0, Math.min(itemCount - 1, index));
      const targetTop = clamped * rowHeight;
      const nextScroll =
        align === 'center'
          ? Math.max(0, targetTop - Math.max(0, (el.clientHeight - rowHeight) / 2))
          : targetTop;
      el.scrollTop = nextScroll;
      syncViewport();
    },
    [itemCount, rowHeight, syncViewport],
  );

  const safeRowH = Math.max(1, rowHeight);
  const totalHeight = itemCount * safeRowH;
  const startIndex = itemCount === 0 ? 0 : Math.max(0, Math.floor(viewport.scrollTop / safeRowH) - overscan);
  const visibleCount = Math.ceil(viewport.height / safeRowH) + overscan * 2;
  const endIndex = itemCount === 0 ? 0 : Math.min(itemCount, startIndex + visibleCount);
  const offsetY = startIndex * safeRowH;

  return {
    containerRef,
    totalHeight,
    startIndex,
    endIndex,
    offsetY,
    viewportWidth: viewport.width,
    onScroll,
    scrollToIndex,
  };
}

export function gpuTransformStyle(offsetY: number): React.CSSProperties {
  return {
    transform: `translate3d(0, ${offsetY}px, 0)`,
    willChange: 'transform',
    contain: 'layout style',
  };
}
