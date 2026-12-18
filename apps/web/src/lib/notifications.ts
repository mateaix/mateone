export interface NotificationPreferences {
  enabled: boolean;
  onSessionComplete: boolean;
  onPermissionNeeded: boolean;
  onTurnError: boolean;
  soundEnabled: boolean;
  onlyWhenBackgrounded: boolean;
}

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

const PREFS_KEY = 'mateone.notificationPrefs.v1';
const BURST_COOLDOWN_MS = 2500;
let lastChimeAtMs = 0;
const recentEventKeys = new Map<string, number>();

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  enabled: true,
  onSessionComplete: true,
  onPermissionNeeded: true,
  onTurnError: true,
  soundEnabled: false,
  onlyWhenBackgrounded: true,
};

export function readNotificationPreferences(): NotificationPreferences {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_NOTIFICATION_PREFS };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_NOTIFICATION_PREFS.enabled,
      onSessionComplete:
        typeof parsed.onSessionComplete === 'boolean'
          ? parsed.onSessionComplete
          : DEFAULT_NOTIFICATION_PREFS.onSessionComplete,
      onPermissionNeeded:
        typeof parsed.onPermissionNeeded === 'boolean'
          ? parsed.onPermissionNeeded
          : DEFAULT_NOTIFICATION_PREFS.onPermissionNeeded,
      onTurnError:
        typeof parsed.onTurnError === 'boolean'
          ? parsed.onTurnError
          : DEFAULT_NOTIFICATION_PREFS.onTurnError,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_NOTIFICATION_PREFS.soundEnabled,
      onlyWhenBackgrounded:
        typeof parsed.onlyWhenBackgrounded === 'boolean'
          ? parsed.onlyWhenBackgrounded
          : DEFAULT_NOTIFICATION_PREFS.onlyWhenBackgrounded,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function writeNotificationPreferences(prefs: NotificationPreferences): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mateone:notification-prefs-changed'));
    }
  } catch {
    // ignore storage errors
  }
}

export function getNotificationPermission(): NotificationPermissionState {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') {
    return 'unsupported';
  }
  try {
    const res = await Notification.requestPermission();
    return res;
  } catch {
    return getNotificationPermission();
  }
}

export function isWindowBackgrounded(): boolean {
  if (typeof document === 'undefined') return true;
  if (document.visibilityState === 'hidden') return true;
  if (typeof document.hasFocus === 'function') {
    return !document.hasFocus();
  }
  return false;
}

export function shouldDeliverNotification(
  prefs: NotificationPreferences,
  eventKind: 'complete' | 'permission' | 'error' | 'test',
  options: { backgrounded?: boolean; dedupeKey?: string; nowMs?: number } = {},
): boolean {
  if (eventKind === 'test') return true;
  if (!prefs.enabled) return false;
  if (eventKind === 'complete' && !prefs.onSessionComplete) return false;
  if (eventKind === 'permission' && !prefs.onPermissionNeeded) return false;
  if (eventKind === 'error' && !prefs.onTurnError) return false;
  if (prefs.onlyWhenBackgrounded && !(options.backgrounded ?? isWindowBackgrounded())) {
    return false;
  }

  const now = options.nowMs ?? Date.now();
  if (options.dedupeKey) {
    const prev = recentEventKeys.get(options.dedupeKey);
    if (prev !== undefined && now - prev < BURST_COOLDOWN_MS) {
      return false;
    }
    recentEventKeys.set(options.dedupeKey, now);
    if (recentEventKeys.size > 40) {
      const oldestKey = recentEventKeys.keys().next().value;
      if (oldestKey) recentEventKeys.delete(oldestKey);
    }
  }
  return true;
}

export function resetNotificationCooldowns(): void {
  recentEventKeys.clear();
  lastChimeAtMs = 0;
}

export function playCompletionChime(kind: 'complete' | 'attention' = 'complete'): boolean {
  const now = Date.now();
  if (now - lastChimeAtMs < 1200) return false;
  lastChimeAtMs = now;
  try {
    const w = globalThis as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return false;
    const ctx = new Ctor();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const baseFreq = kind === 'complete' ? 587.33 : 440;
    osc.frequency.setValueAtTime(baseFreq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(
      kind === 'complete' ? 880 : 523.25,
      ctx.currentTime + 0.14,
    );
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
    return true;
  } catch {
    return false;
  }
}

export function dispatchDesktopAlert(params: {
  kind: 'complete' | 'permission' | 'error' | 'test';
  title: string;
  body: string;
  dedupeKey?: string;
  onClick?: () => void;
}): boolean {
  const prefs = readNotificationPreferences();
  if (
    !shouldDeliverNotification(prefs, params.kind, {
      dedupeKey: params.dedupeKey,
    })
  ) {
    return false;
  }

  let notified = false;
  if (getNotificationPermission() === 'granted') {
    try {
      const note = new Notification(params.title, {
        body: params.body,
        silent: true,
      });
      if (params.onClick) {
        note.onclick = () => {
          try {
            window.focus();
          } catch {
            // ignore
          }
          params.onClick?.();
        };
      }
      notified = true;
    } catch {
      notified = false;
    }
  }

  if (prefs.soundEnabled || params.kind === 'test') {
    const chimed = playCompletionChime(params.kind === 'complete' ? 'complete' : 'attention');
    notified = notified || chimed;
  }
  return notified;
}
