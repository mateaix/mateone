export const APPEARANCE_PREFS_STORAGE_KEY = 'mateone.appearance.prefs.v1';
export const APPEARANCE_PREFS_CHANGED_EVENT = 'mateone:appearance-prefs-changed';

export const FONT_SCALE_STEPS = [90, 95, 100, 105, 110, 115, 125] as const;
export type FontScaleStep = (typeof FONT_SCALE_STEPS)[number];
export type UserBubbleStyle = 'tinted' | 'outlined' | 'minimal';

export interface AppearancePrefs {
  fontScalePct: FontScaleStep;
  userBubbleStyle: UserBubbleStyle;
}

export const DEFAULT_APPEARANCE_PREFS: AppearancePrefs = {
  fontScalePct: 100,
  userBubbleStyle: 'tinted',
};

const VALID_BUBBLE_STYLES: ReadonlySet<string> = new Set(['tinted', 'outlined', 'minimal']);

export function clampFontScaleStep(value: number): FontScaleStep {
  if (!Number.isFinite(value)) return 100;
  let best: FontScaleStep = FONT_SCALE_STEPS[0];
  let bestDiff = Math.abs(value - best);
  for (const step of FONT_SCALE_STEPS) {
    const diff = Math.abs(value - step);
    if (diff < bestDiff) {
      best = step;
      bestDiff = diff;
    }
  }
  return best;
}

export function stepFontScale(current: FontScaleStep, delta: -1 | 1): FontScaleStep {
  const idx = FONT_SCALE_STEPS.indexOf(current);
  const safeIdx = idx === -1 ? FONT_SCALE_STEPS.indexOf(100) : idx;
  const nextIdx = Math.max(0, Math.min(FONT_SCALE_STEPS.length - 1, safeIdx + delta));
  return FONT_SCALE_STEPS[nextIdx];
}

export function normalizeAppearancePrefs(raw: unknown): AppearancePrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_APPEARANCE_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  const scaleRaw = Number(obj.fontScalePct);
  const bubbleRaw = typeof obj.userBubbleStyle === 'string' ? obj.userBubbleStyle : '';
  return {
    fontScalePct: clampFontScaleStep(Number.isFinite(scaleRaw) ? scaleRaw : 100),
    userBubbleStyle: VALID_BUBBLE_STYLES.has(bubbleRaw)
      ? (bubbleRaw as UserBubbleStyle)
      : 'tinted',
  };
}

export function applyAppearancePrefsToDocument(prefs: AppearancePrefs): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--mo-chat-font-scale', String(prefs.fontScalePct / 100));
  root.dataset.userBubble = prefs.userBubbleStyle;
}

export function readAppearancePrefs(): AppearancePrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_APPEARANCE_PREFS };
  try {
    const raw = window.localStorage.getItem(APPEARANCE_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE_PREFS };
    return normalizeAppearancePrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APPEARANCE_PREFS };
  }
}

export function writeAppearancePrefs(prefs: AppearancePrefs): AppearancePrefs {
  const normalized = normalizeAppearancePrefs(prefs);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(APPEARANCE_PREFS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
    applyAppearancePrefsToDocument(normalized);
    window.dispatchEvent(new CustomEvent(APPEARANCE_PREFS_CHANGED_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function resetAppearancePrefs(): AppearancePrefs {
  return writeAppearancePrefs({ ...DEFAULT_APPEARANCE_PREFS });
}
