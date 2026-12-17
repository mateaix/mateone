import type { UiSelectOption } from '../../components/ui';

const QUOTA_ERROR_PATTERNS = [
  /\b429\b/,
  /rate[\s_-]?limit/i,
  /too many requests/i,
  /quota[\s_-]?(exceeded|exhausted|reached|limit)/i,
  /usage[\s_-]?limit/i,
  /credits?[\s_-]?(exhausted|insufficient|depleted)/i,
  /overloaded/i,
  /\b1113\b/,
  /capacity/i,
];

const NON_RETRYABLE_AUTH_PATTERNS = [
  /\b401\b/,
  /\b403\b/,
  /invalid[\s_-]?api[\s_-]?key/i,
  /unauthorized/i,
  /authentication/i,
  /permission denied/i,
];

export function isQuotaOrRateLimitError(message: string): boolean {
  const msg = message.trim();
  if (!msg) return false;
  if (NON_RETRYABLE_AUTH_PATTERNS.some((re) => re.test(msg))) {
    return false;
  }
  return QUOTA_ERROR_PATTERNS.some((re) => re.test(msg));
}

export function resolveFailoverRetryTarget(params: {
  error: unknown;
  failoverAttempted?: boolean;
  currentSelection: string;
  options: UiSelectOption[];
  companionFallbacks?: string[];
}): { value: string; label: string } | null {
  const { error, failoverAttempted, currentSelection, options, companionFallbacks } = params;
  if (failoverAttempted) return null;
  if (error instanceof Error && error.name === 'AbortError') return null;
  const errMsg = error instanceof Error ? error.message : String(error ?? '');
  if (!isQuotaOrRateLimitError(errMsg)) return null;
  return pickNextFailoverSelection({ currentSelection, options, companionFallbacks });
}

export function pickNextFailoverSelection(params: {
  currentSelection: string;
  options: UiSelectOption[];
  companionFallbacks?: string[];
  unavailableBadgeLabels?: string[];
}): { value: string; label: string } | null {
  const {
    currentSelection,
    options,
    companionFallbacks = [],
    unavailableBadgeLabels = ['Unavailable', '已下架', '利用不可', 'No disponible', '사용 불가'],
  } = params;

  const isEligible = (opt: UiSelectOption): boolean => {
    if (!opt.value || opt.value === 'auto' || opt.value === 'none') return false;
    if (opt.value === currentSelection) return false;
    if (opt.badge && unavailableBadgeLabels.includes(opt.badge)) return false;
    return true;
  };

  for (const fb of companionFallbacks) {
    const clean = fb.trim().toLowerCase();
    if (!clean) continue;
    const matched = options.find(
      (opt) =>
        isEligible(opt) &&
        (opt.value.toLowerCase() === clean ||
          opt.value.toLowerCase().endsWith(`::${clean}`) ||
          opt.label.toLowerCase() === clean),
    );
    if (matched) return { value: matched.value, label: matched.label };
  }

  const next = options.find(isEligible);
  return next ? { value: next.value, label: next.label } : null;
}
