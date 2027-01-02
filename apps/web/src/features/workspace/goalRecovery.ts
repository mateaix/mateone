import type { GoalStatus, GoalUpdatePatch, SessionGoalRecord } from './goalApi';
import { formatCompactTokens } from './sessionTelemetry';

export const USAGE_LIMIT_REASON = 'usage_limit';
export const CAPACITY_OVERLOAD_REASON = 'capacity_overload';
export const NETWORK_OUTAGE_REASON = 'network_outage';

export const MAX_CONSECUTIVE_OVERLOAD_ATTEMPTS = 4;
export const MAX_NETWORK_ONLINE_ATTEMPTS = 8;
export const MAX_NETWORK_RECOVERY_WINDOW_MS = 30 * 60 * 1000;
export const DEFAULT_WAITING_RECHECK_MS = 30 * 60 * 1000;

const OVERLOAD_BACKOFF_MS = [30_000, 60_000, 120_000, 180_000];
const NETWORK_BACKOFF_MS = [15_000, 30_000, 60_000, 120_000];
const USAGE_LIMIT_BACKOFF_MS = [60_000, 180_000, 600_000];
const MAX_RECOVERY_TIMER_MS = 6 * 60 * 60 * 1000;

export type GoalErrorKind = 'usage_limit' | 'overload' | 'network' | 'fatal';

export interface ClassifiedGoalError {
  kind: GoalErrorKind;
  retryAfterMs?: number;
  resetAtMs?: number;
}

export function redactGoalSecretText(raw: string): string {
  return raw
    .replace(/\b(?:sk|gsk|xai|hf|pk|ak)[-_][A-Za-z0-9_-]{8,}\b/gi, '[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9_.-]{8,}\b/gi, 'Bearer [redacted]')
    .replace(/([?&](?:api[_-]?key|token|access[_-]?token|key)=)[^&\s]+/gi, '$1[redacted]')
    .trim();
}

export function classifyGoalTurnError(
  errorMessage: string | undefined,
  nowMs = Date.now(),
): ClassifiedGoalError {
  const msg = (errorMessage ?? '').trim();
  if (!msg) return { kind: 'fatal' };
  const lower = msg.toLowerCase();

  // Never retry hard auth, billing depletion, safety/policy refusal, or invalid request errors
  if (
    /\b(401|403|404)\b/.test(lower) ||
    /(unauthorized|forbidden|invalid[_\s-]*api[_\s-]*key|authentication failed|model not found|invalid model|unsupported parameter)/.test(
      lower,
    ) ||
    /(insufficient[\s_-]*quota|insufficient[\s_-]*credits?|credit[\s_-]*balance|billing[\s_-]*limit|account[\s_-]*depleted|payment[\s_-]*required|\b402\b|余额不足|额度已用完|欠费)/.test(
      lower,
    ) ||
    /(content[_\s-]*filter|cyberpolicy|policy[_\s-]*refusal|safety[_\s-]*refusal|misalignmentpolicyviolation|acp-policy-refusal)/.test(
      lower,
    )
  ) {
    return { kind: 'fatal' };
  }

  // Rate limit / temporary quota window (including Chinese provider rate-limit messages)
  if (
    /\b429\b/.test(lower) ||
    /\[1308\]|已达到\s*(?:5\s*小时|每周)的使用上限|请求过于频繁|触发限流|请稍后重试|(\d+)\s*(?:秒|分钟)后重试/.test(
      msg,
    ) ||
    /(rate[\s_-]*limit|too many requests|usage[\s_-]*limit|quota[\s_-]*exceeded|retry[\s_-]*after)/.test(
      lower,
    )
  ) {
    const retryAfterMatch = /retry[\s_-]*after\s*[:=]?\s*(\d{1,5})\s*(?:s|sec|seconds?)?/i.exec(msg);
    const zhRetryMatch = /(\d{1,4})\s*(秒|分钟)后重试/.exec(msg);
    const parsedRetrySec = retryAfterMatch
      ? Number(retryAfterMatch[1])
      : zhRetryMatch
        ? Number(zhRetryMatch[1]) * (zhRetryMatch[2] === '分钟' ? 60 : 1)
        : Number.NaN;
    const retryAfterMs = Number.isFinite(parsedRetrySec)
      ? Math.max(5_000, Math.min(MAX_RECOVERY_TIMER_MS, parsedRetrySec * 1000))
      : undefined;
    const isoMatch = /\b(20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\b/.exec(msg);
    const parsedReset = isoMatch ? Date.parse(isoMatch[1]) : Number.NaN;
    const resetAtMs =
      Number.isFinite(parsedReset) && parsedReset > nowMs
        ? Math.min(parsedReset, nowMs + MAX_RECOVERY_TIMER_MS)
        : undefined;
    return { kind: 'usage_limit', retryAfterMs, resetAtMs };
  }

  // Service capacity / transient overload
  if (
    /\b(502|503|529)\b/.test(lower) ||
    /(overloaded|capacity|high demand|temporarily unavailable|server busy)/.test(lower)
  ) {
    return { kind: 'overload' };
  }

  // Connectivity / network drops
  if (
    /(failed to fetch|networkerror|econnreset|econnrefused|etimedout|enotfound|err_network|socket hang up|offline|timed out|connection closed)/.test(
      lower,
    )
  ) {
    return { kind: 'network' };
  }

  return { kind: 'fatal' };
}

export interface GoalRecoveryDecision {
  nextStatus: GoalStatus;
  patch: Partial<GoalUpdatePatch>;
}

export function computeGoalRecoveryDecision(
  goal: SessionGoalRecord,
  errorMessage: string | undefined,
  nowMs: number,
): GoalRecoveryDecision {
  const classified = classifyGoalTurnError(errorMessage, nowMs);
  const safeMsg = errorMessage?.trim()
    ? redactGoalSecretText(errorMessage.trim()).slice(0, 240)
    : 'unknown error';

  if (classified.kind === 'usage_limit') {
    const attemptIdx = Math.min(USAGE_LIMIT_BACKOFF_MS.length - 1, Math.max(0, goal.networkOnlineAttempts));
    const resetAt =
      classified.resetAtMs ??
      nowMs + (classified.retryAfterMs ?? USAGE_LIMIT_BACKOFF_MS[attemptIdx]);
    return {
      nextStatus: 'usageLimited',
      patch: {
        status: 'usageLimited',
        lastReason: USAGE_LIMIT_REASON,
        usageResetAt: Math.min(resetAt, nowMs + MAX_RECOVERY_TIMER_MS),
        networkOnlineAttempts: goal.networkOnlineAttempts + 1,
        waitingSince: null,
      },
    };
  }

  if (classified.kind === 'overload') {
    const nextAttempts = goal.networkOnlineAttempts + 1;
    if (nextAttempts > MAX_CONSECUTIVE_OVERLOAD_ATTEMPTS) {
      return {
        nextStatus: 'blocked',
        patch: {
          status: 'blocked',
          lastReason: `turn failed: ${safeMsg}`,
          usageResetAt: null,
          waitingSince: null,
        },
      };
    }
    const backoff = OVERLOAD_BACKOFF_MS[Math.min(OVERLOAD_BACKOFF_MS.length - 1, nextAttempts - 1)];
    return {
      nextStatus: 'usageLimited',
      patch: {
        status: 'usageLimited',
        lastReason: CAPACITY_OVERLOAD_REASON,
        usageResetAt: nowMs + backoff,
        networkOnlineAttempts: nextAttempts,
        waitingSince: null,
      },
    };
  }

  if (classified.kind === 'network') {
    const firstFailedAt = goal.networkFirstFailedAt ?? nowMs;
    const nextAttempts = goal.networkOnlineAttempts + 1;
    const exceededWindow = nowMs - firstFailedAt >= MAX_NETWORK_RECOVERY_WINDOW_MS;
    if (exceededWindow || nextAttempts > MAX_NETWORK_ONLINE_ATTEMPTS) {
      return {
        nextStatus: 'blocked',
        patch: {
          status: 'blocked',
          lastReason: `turn failed: ${safeMsg}`,
          usageResetAt: null,
          networkFirstFailedAt: null,
          networkOnlineAttempts: 0,
          waitingSince: null,
        },
      };
    }
    const backoff = NETWORK_BACKOFF_MS[Math.min(NETWORK_BACKOFF_MS.length - 1, nextAttempts - 1)];
    return {
      nextStatus: 'usageLimited',
      patch: {
        status: 'usageLimited',
        lastReason: NETWORK_OUTAGE_REASON,
        usageResetAt: nowMs + backoff,
        networkFirstFailedAt: firstFailedAt,
        networkOnlineAttempts: nextAttempts,
        waitingSince: null,
      },
    };
  }

  return {
    nextStatus: 'blocked',
    patch: {
      status: 'blocked',
      lastReason: `turn failed: ${safeMsg}`,
      usageResetAt: null,
      networkFirstFailedAt: null,
      networkOnlineAttempts: 0,
      waitingSince: null,
    },
  };
}

export function formatGoalRetryTime(resetAtMs: number | null | undefined, nowMs = Date.now()): string {
  if (resetAtMs == null || !Number.isFinite(resetAtMs)) return '';
  const diffSec = Math.ceil((resetAtMs - nowMs) / 1000);
  if (diffSec <= 0) return 'now';
  if (diffSec < 90) return `${diffSec}s`;
  const d = new Date(resetAtMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatGoalListEntry(g: {
  title: string;
  objective?: string;
  status?: string;
  turnsUsed?: number;
  maxTurns?: number | null;
  tokensUsed?: number;
  progressPct?: number;
  waitingSince?: number | null;
  usageResetAt?: number | null;
  checkIntervalMs?: number | null;
}): string {
  const status =
    g.status === 'active' && g.waitingSince != null ? 'active · waiting' : g.status || 'active';
  const label = g.title || g.objective || 'Goal';
  const parts: string[] = [];
  if (typeof g.turnsUsed === 'number' && (g.turnsUsed > 0 || g.maxTurns != null)) {
    parts.push(g.maxTurns != null ? `${g.turnsUsed}/${g.maxTurns} turns` : `${g.turnsUsed} turns`);
  }
  if (typeof g.tokensUsed === 'number' && g.tokensUsed > 0) {
    parts.push(`${formatCompactTokens(g.tokensUsed)} tok`);
  }
  if (g.status === 'usageLimited' && g.usageResetAt != null) {
    const retry = formatGoalRetryTime(g.usageResetAt);
    if (retry) parts.push(`retry ${retry}`);
  } else if (parts.length === 0 && typeof g.progressPct === 'number') {
    parts.push(`${g.progressPct}%`);
  }
  return `[${status}] ${label}${parts.length > 0 ? ` · ${parts.join(' · ')}` : ''}`;
}
