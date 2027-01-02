export const DEFAULT_MESSAGE_WINDOW_SIZE = 40;
export const MESSAGE_WINDOW_LOAD_STEP = 40;

export interface MessageWindowSlice {
  startIndex: number;
  hiddenCount: number;
  effectiveVisibleCount: number;
}

export function computeMessageWindow(
  totalCount: number,
  visibleCount: number,
): MessageWindowSlice {
  const safeTotal = Math.max(0, totalCount);
  const safeVisible = Math.max(1, visibleCount);
  const startIndex = Math.max(0, safeTotal - safeVisible);
  return {
    startIndex,
    hiddenCount: startIndex,
    effectiveVisibleCount: safeTotal - startIndex,
  };
}

export function expandWindowForMessageIndex(
  totalCount: number,
  currentVisibleCount: number,
  targetIndex: number,
  contextMargin = 6,
): number {
  if (targetIndex < 0 || targetIndex >= totalCount) {
    return currentVisibleCount;
  }
  const requiredStart = Math.max(0, targetIndex - Math.max(0, contextMargin));
  const requiredVisible = totalCount - requiredStart;
  return Math.max(currentVisibleCount, requiredVisible);
}

export function computeNextLoadBatch(
  hiddenCount: number,
  step = MESSAGE_WINDOW_LOAD_STEP,
): number {
  return Math.min(Math.max(0, hiddenCount), step);
}
