export const IME_ESCAPE_GRACE_MS = 60;

export interface ImeGuardState {
  composing: boolean;
  lastCompositionEndAt: number;
}

export interface ImeKeyEventLike {
  isComposing?: boolean;
  keyCode?: number;
  which?: number;
  key?: string;
}

const sharedImeState: ImeGuardState = {
  composing: false,
  lastCompositionEndAt: 0,
};

export function recordImeCompositionStart(): void {
  sharedImeState.composing = true;
}

export function recordImeCompositionEnd(now = Date.now()): void {
  sharedImeState.composing = false;
  sharedImeState.lastCompositionEndAt = now;
}

export function getImeGuardState(): ImeGuardState {
  return {
    composing: sharedImeState.composing,
    lastCompositionEndAt: sharedImeState.lastCompositionEndAt,
  };
}

export function resetImeGuardState(): void {
  sharedImeState.composing = false;
  sharedImeState.lastCompositionEndAt = 0;
}

/**
 * Guard keyboard events against IME composition cancellation quirks
 * (e.g. WKWebView firing keyCode 229 or a trailing Escape shortly after compositionend).
 */
export function isImeKeyEvent(
  e: ImeKeyEventLike,
  state?: Partial<ImeGuardState>,
  now = Date.now(),
): boolean {
  if (Boolean(e.isComposing)) return true;
  if (e.keyCode === 229 || e.which === 229) return true;
  if (e.key === 'Process') return true;
  if (Boolean(state?.composing)) return true;
  if (
    e.key === 'Escape' &&
    typeof state?.lastCompositionEndAt === 'number' &&
    state.lastCompositionEndAt > 0 &&
    now - state.lastCompositionEndAt <= IME_ESCAPE_GRACE_MS
  ) {
    return true;
  }
  return false;
}
