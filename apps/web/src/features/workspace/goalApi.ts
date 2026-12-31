import { apiRequest } from '../../lib/api';

export type GoalStatus =
  | 'active'
  | 'paused'
  | 'blocked'
  | 'complete'
  | 'budgetLimited'
  | 'usageLimited';

export interface GoalLimits {
  maxTurns: number | null;
  budgetTokens: number | null;
  noProgressLimit: number | null;
}

export const DEFAULT_GOAL_LIMITS: GoalLimits = {
  maxTurns: null,
  budgetTokens: null,
  noProgressLimit: 3,
};

export interface SessionGoalRecord {
  id: string;
  sessionId: string | null;
  title: string;
  objective: string;
  acceptanceCriteria: string | null;
  status: GoalStatus;
  progressPct: number;
  maxTurns: number | null;
  budgetTokens: number | null;
  noProgressLimit: number | null;
  turnsUsed: number;
  tokensUsed: number;
  noProgressStreak: number;
  lastReason: string | null;
  waitingSince: number | null;
  usageResetAt: number | null;
  networkFirstFailedAt: number | null;
  networkOnlineAttempts: number;
  checkIntervalMs: number | null;
  startedAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface CreateSessionGoalInput {
  sessionId?: string | null;
  title?: string;
  objective: string;
  acceptanceCriteria?: string;
  limits?: Partial<GoalLimits>;
}

export type GoalUpdatePatch = Partial<{
  title: string;
  objective: string;
  status: GoalStatus;
  progressPct: number;
  maxTurns: number | null;
  budgetTokens: number | null;
  noProgressLimit: number | null;
  turnsUsed: number;
  tokensUsed: number;
  noProgressStreak: number;
  lastReason: string | null;
  waitingSince: number | null;
  usageResetAt: number | null;
  networkFirstFailedAt: number | null;
  networkOnlineAttempts: number;
}>;

const KNOWN_STATUSES = new Set<GoalStatus>([
  'active',
  'paused',
  'blocked',
  'complete',
  'budgetLimited',
  'usageLimited',
]);

export function normalizeGoalRecord(raw: Record<string, unknown>): SessionGoalRecord {
  const now = Date.now();
  const rawStatus = String(raw.status ?? 'active');
  const status: GoalStatus =
    rawStatus === 'achieved'
      ? 'complete'
      : rawStatus === 'cancelled'
        ? 'paused'
        : KNOWN_STATUSES.has(rawStatus as GoalStatus)
          ? (rawStatus as GoalStatus)
          : 'active';
  const title = String(raw.title ?? raw.objective ?? 'Goal');
  const objective = String(raw.objective || raw.description || title).trim() || title;
  return {
    id: String(raw.id ?? ''),
    sessionId: typeof raw.sessionId === 'string' && raw.sessionId.trim() ? raw.sessionId.trim() : null,
    title,
    objective,
    acceptanceCriteria: typeof raw.acceptanceCriteria === 'string' ? raw.acceptanceCriteria : null,
    status,
    progressPct: typeof raw.progressPct === 'number' ? raw.progressPct : status === 'complete' ? 100 : 0,
    maxTurns: typeof raw.maxTurns === 'number' && raw.maxTurns > 0 ? Math.floor(raw.maxTurns) : null,
    budgetTokens:
      typeof raw.budgetTokens === 'number' && raw.budgetTokens > 0
        ? Math.floor(raw.budgetTokens)
        : null,
    noProgressLimit:
      raw.noProgressLimit === null
        ? null
        : typeof raw.noProgressLimit === 'number' && raw.noProgressLimit > 0
          ? Math.floor(raw.noProgressLimit)
          : DEFAULT_GOAL_LIMITS.noProgressLimit,
    turnsUsed: typeof raw.turnsUsed === 'number' && raw.turnsUsed >= 0 ? Math.floor(raw.turnsUsed) : 0,
    tokensUsed: typeof raw.tokensUsed === 'number' && raw.tokensUsed >= 0 ? Math.floor(raw.tokensUsed) : 0,
    noProgressStreak:
      typeof raw.noProgressStreak === 'number' && raw.noProgressStreak >= 0
        ? Math.floor(raw.noProgressStreak)
        : 0,
    lastReason: typeof raw.lastReason === 'string' ? raw.lastReason : null,
    waitingSince: typeof raw.waitingSince === 'number' ? raw.waitingSince : null,
    usageResetAt: typeof raw.usageResetAt === 'number' ? raw.usageResetAt : null,
    networkFirstFailedAt:
      typeof raw.networkFirstFailedAt === 'number' ? raw.networkFirstFailedAt : null,
    networkOnlineAttempts:
      typeof raw.networkOnlineAttempts === 'number' && raw.networkOnlineAttempts >= 0
        ? Math.floor(raw.networkOnlineAttempts)
        : 0,
    checkIntervalMs: typeof raw.checkIntervalMs === 'number' ? raw.checkIntervalMs : null,
    startedAt: typeof raw.startedAt === 'number' && raw.startedAt > 0 ? raw.startedAt : now,
    createdAt: typeof raw.createdAt === 'number' && raw.createdAt > 0 ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && raw.updatedAt > 0 ? raw.updatedAt : now,
  };
}

export async function listWorkspaceGoals(): Promise<SessionGoalRecord[]> {
  const res = await apiRequest<Array<Record<string, unknown>>>('/api/v1/goals');
  return Array.isArray(res) ? res.map(normalizeGoalRecord) : [];
}

export async function fetchSessionGoal(sessionId: string): Promise<SessionGoalRecord | null> {
  const trimmed = sessionId.trim();
  if (!trimmed) return null;
  const res = await apiRequest<Array<Record<string, unknown>>>(
    `/api/v1/goals?sessionId=${encodeURIComponent(trimmed)}`,
  );
  if (!Array.isArray(res) || res.length === 0) return null;
  return normalizeGoalRecord(res[0]);
}

export async function createSessionGoal(
  input: CreateSessionGoalInput,
): Promise<SessionGoalRecord> {
  const objective = input.objective.trim();
  const title = (input.title?.trim() || objective.slice(0, 60)).trim();
  const limits = {
    maxTurns: input.limits?.maxTurns ?? null,
    budgetTokens: input.limits?.budgetTokens ?? null,
    noProgressLimit:
      input.limits?.noProgressLimit === undefined
        ? DEFAULT_GOAL_LIMITS.noProgressLimit
        : input.limits.noProgressLimit,
  };
  const created = await apiRequest<Record<string, unknown>>('/api/v1/goals', {
    method: 'POST',
    body: JSON.stringify({
      sessionId: input.sessionId ?? null,
      title,
      objective,
      acceptanceCriteria: input.acceptanceCriteria?.trim() || objective,
      maxTurns: limits.maxTurns,
      budgetTokens: limits.budgetTokens,
      noProgressLimit: limits.noProgressLimit,
    }),
  });
  return normalizeGoalRecord(created);
}

export async function updateSessionGoal(
  id: string,
  patch: GoalUpdatePatch,
): Promise<SessionGoalRecord> {
  const updated = await apiRequest<Record<string, unknown>>(
    `/api/v1/goals/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
  return normalizeGoalRecord(updated);
}

export async function deleteSessionGoal(id: string): Promise<void> {
  await apiRequest(`/api/v1/goals/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
