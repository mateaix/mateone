import type { UiSelectOption } from '../../components/ui';
import { isContextOverflowErrorMessage } from './contextCompaction';
import { getActiveCooldown, recordSelectionCooldown } from './cooldownTracker';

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

const NON_FAILOVER_TRANSIENT_NETWORK_PATTERNS = [
  /\bECONNREFUSED\b/i,
  /\bECONNRESET\b/i,
  /\bETIMEDOUT\b/i,
  /\bENOTFOUND\b/i,
  /\bEAI_AGAIN\b/i,
  /failed to fetch/i,
  /network(?:\s+is)?\s+unreachable/i,
  /socket hang up/i,
  /upstream_loopback_refused/i,
  /\[CLI_UPSTREAM_UNREACHABLE\]/,
];

export interface FailoverTargetResult {
  value: string;
  label: string;
  resetAtMs?: number;
}

export function isQuotaOrRateLimitError(message: string): boolean {
  const msg = message.trim();
  if (!msg) return false;
  if (isContextOverflowErrorMessage(msg)) return false;
  if (NON_RETRYABLE_AUTH_PATTERNS.some((re) => re.test(msg))) {
    return false;
  }
  if (NON_FAILOVER_TRANSIENT_NETWORK_PATTERNS.some((re) => re.test(msg))) {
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
  nowMs?: number;
}): FailoverTargetResult | null {
  const { error, failoverAttempted, currentSelection, options, companionFallbacks, nowMs } = params;
  if (error instanceof Error && error.name === 'AbortError') return null;
  const errMsg = error instanceof Error ? error.message : String(error ?? '');
  if (!isQuotaOrRateLimitError(errMsg)) return null;
  const recorded = recordSelectionCooldown(currentSelection, errMsg, nowMs);
  if (failoverAttempted) return null;
  const picked = pickNextFailoverSelection({ currentSelection, options, companionFallbacks, nowMs });
  if (!picked) return null;
  return {
    ...picked,
    resetAtMs: recorded?.untilMs,
  };
}

export function pickNextFailoverSelection(params: {
  currentSelection: string;
  options: UiSelectOption[];
  companionFallbacks?: string[];
  unavailableBadgeLabels?: string[];
  nowMs?: number;
}): FailoverTargetResult | null {
  const {
    currentSelection,
    options,
    companionFallbacks = [],
    unavailableBadgeLabels = ['Unavailable', '已下架', '利用不可', 'No disponible', '사용 불가'],
    nowMs = Date.now(),
  } = params;

  const isEligible = (opt: UiSelectOption): boolean => {
    if (!opt.value || opt.value === 'auto' || opt.value === 'none') return false;
    if (opt.value === currentSelection) return false;
    if (opt.badge && unavailableBadgeLabels.includes(opt.badge)) return false;
    return true;
  };

  const isHealthy = (opt: UiSelectOption): boolean => !getActiveCooldown(opt.value, nowMs);

  for (const fb of companionFallbacks) {
    const clean = fb.trim().toLowerCase();
    if (!clean) continue;
    const matched = options.find(
      (opt) =>
        isEligible(opt) &&
        isHealthy(opt) &&
        (opt.value.toLowerCase() === clean ||
          opt.value.toLowerCase().endsWith(`::${clean}`) ||
          opt.label.toLowerCase() === clean),
    );
    if (matched) return { value: matched.value, label: matched.label };
  }

  const healthyNext = options.find((opt) => isEligible(opt) && isHealthy(opt));
  if (healthyNext) return { value: healthyNext.value, label: healthyNext.label };

  // If every eligible fallback is currently cooling down, choose the one whose cooldown expires earliest.
  const eligible = options.filter(isEligible);
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    const ca = getActiveCooldown(a.value, nowMs)?.untilMs ?? 0;
    const cb = getActiveCooldown(b.value, nowMs)?.untilMs ?? 0;
    return ca - cb;
  });
  const soonest = eligible[0];
  return soonest ? { value: soonest.value, label: soonest.label } : null;
}
