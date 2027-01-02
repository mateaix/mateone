export const MAX_TIMER_SLICE_MS = 60_000;
export const SLEEP_JUMP_THRESHOLD_MS = 15_000;
export const POST_WAKE_GRACE_MS = 4_000;

export interface ScheduleDeadlineOptions {
  maxSliceMs?: number;
  now?: () => number;
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
}

/**
 * Schedule a wall-clock deadline by chaining clamped timer slices.
 * Prevents long setTimeout drift across system sleep/wake or clock jumps.
 */
export function scheduleDeadline(
  deadlineMs: number,
  onDue: () => void,
  opts: ScheduleDeadlineOptions = {},
): () => void {
  const maxSliceMs = Math.max(10, opts.maxSliceMs ?? MAX_TIMER_SLICE_MS);
  const nowFn = opts.now ?? (() => Date.now());
  const setTimer = opts.setTimeoutFn ?? ((cb: () => void, ms: number) => globalThis.setTimeout(cb, ms));
  const clearTimer = opts.clearTimeoutFn ?? ((id: ReturnType<typeof setTimeout>) => globalThis.clearTimeout(id));

  let cancelled = false;
  let fired = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const arm = () => {
    if (cancelled || fired) return;
    const remaining = deadlineMs - nowFn();
    if (remaining <= 0) {
      fired = true;
      onDue();
      return;
    }
    const slice = Math.min(remaining, maxSliceMs);
    timerId = setTimer(() => {
      timerId = null;
      arm();
    }, slice);
  };

  arm();

  return () => {
    cancelled = true;
    if (timerId != null) {
      clearTimer(timerId);
      timerId = null;
    }
  };
}

export interface SleepGateOptions {
  graceMs?: number;
  jumpThresholdMs?: number;
  pollMs?: number;
  now?: () => number;
}

export interface SleepGate {
  isHeld: (now?: number) => boolean;
  markWake: (now?: number) => void;
  notifyWallJump: (prevNow: number, currNow: number) => boolean;
  waitUntilAwake: (signal?: AbortSignal) => Promise<boolean>;
  dispose: () => void;
}

/**
 * Tracks system sleep/wake transitions via wall-clock jumps, visibility changes,
 * and network online events so autonomous goals briefly pause after wake instead
 * of burning retry budget before Wi-Fi reconnects.
 */
export function createSleepGate(opts: SleepGateOptions = {}): SleepGate {
  const graceMs = Math.max(0, opts.graceMs ?? POST_WAKE_GRACE_MS);
  const jumpThresholdMs = Math.max(1_000, opts.jumpThresholdMs ?? SLEEP_JUMP_THRESHOLD_MS);
  const pollMs = Math.max(500, opts.pollMs ?? 5_000);
  const nowFn = opts.now ?? (() => Date.now());

  let heldUntilMs = 0;
  let lastTickMs = nowFn();
  let lastHiddenAtMs: number | null = null;
  let wakeWaiters = new Set<() => void>();
  let releaseTimer: ReturnType<typeof setTimeout> | null = null;

  const flushWaiters = () => {
    if (wakeWaiters.size === 0) return;
    const list = [...wakeWaiters];
    wakeWaiters.clear();
    for (const resolve of list) resolve();
  };

  const scheduleRelease = () => {
    if (releaseTimer != null) {
      globalThis.clearTimeout(releaseTimer);
      releaseTimer = null;
    }
    const remaining = heldUntilMs - nowFn();
    if (remaining <= 0) {
      flushWaiters();
      return;
    }
    releaseTimer = globalThis.setTimeout(() => {
      releaseTimer = null;
      if (nowFn() >= heldUntilMs) {
        flushWaiters();
      } else {
        scheduleRelease();
      }
    }, remaining);
  };

  const markWake = (now = nowFn()) => {
    heldUntilMs = Math.max(heldUntilMs, now + graceMs);
    lastTickMs = now;
    scheduleRelease();
  };

  const notifyWallJump = (prevNow: number, currNow: number): boolean => {
    if (currNow - prevNow > pollMs + jumpThresholdMs) {
      markWake(currNow);
      return true;
    }
    return false;
  };

  const isHeld = (now = nowFn()): boolean => now < heldUntilMs;

  const waitUntilAwake = (signal?: AbortSignal): Promise<boolean> => {
    if (signal?.aborted) return Promise.resolve(false);
    if (!isHeld()) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        wakeWaiters.delete(onAwake);
        signal?.removeEventListener('abort', onAbort);
        resolve(ok);
      };
      const onAwake = () => done(true);
      const onAbort = () => done(false);
      wakeWaiters.add(onAwake);
      signal?.addEventListener('abort', onAbort, { once: true });
      scheduleRelease();
    });
  };

  let pollId: ReturnType<typeof setInterval> | null = null;
  const onVisibility = () => {
    if (typeof document === 'undefined') return;
    const now = nowFn();
    if (document.visibilityState === 'hidden') {
      lastHiddenAtMs = now;
    } else if (document.visibilityState === 'visible') {
      if (lastHiddenAtMs != null && now - lastHiddenAtMs > jumpThresholdMs) {
        markWake(now);
      }
      lastHiddenAtMs = null;
    }
  };
  const onOnline = () => {
    if (isHeld()) {
      heldUntilMs = Math.min(heldUntilMs, nowFn() + 800);
      scheduleRelease();
    }
  };

  if (typeof window !== 'undefined') {
    pollId = globalThis.setInterval(() => {
      const now = nowFn();
      notifyWallJump(lastTickMs, now);
      lastTickMs = now;
    }, pollMs);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    window.addEventListener('online', onOnline);
  }

  return {
    isHeld,
    markWake,
    notifyWallJump,
    waitUntilAwake,
    dispose: () => {
      if (pollId != null) {
        globalThis.clearInterval(pollId);
        pollId = null;
      }
      if (releaseTimer != null) {
        globalThis.clearTimeout(releaseTimer);
        releaseTimer = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
      }
      flushWaiters();
    },
  };
}
