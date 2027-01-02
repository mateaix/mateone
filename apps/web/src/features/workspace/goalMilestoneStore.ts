export type GoalMilestoneKind =
  | 'started'
  | 'objective_updated'
  | 'complete'
  | 'blocked'
  | 'budgetLimited'
  | 'paused'
  | 'compaction_storm';

export interface GoalMilestoneRecord {
  id: string;
  sessionId: string;
  goalId: string;
  kind: GoalMilestoneKind;
  objective: string;
  reason?: string | null;
  turnsUsed: number;
  tokensUsed: number;
  timestamp: number;
  dismissed?: boolean;
}

export const GOAL_MILESTONES_STORAGE_KEY = 'mateone.goalMilestones.v1';
export const GOAL_MILESTONES_UPDATED_EVENT = 'mateone:goal-milestones-updated';
const MAX_MILESTONES_PER_SESSION = 30;

type MilestoneMap = Record<string, GoalMilestoneRecord[]>;

let memoryFallback: MilestoneMap = {};

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore inaccessible storage
  }
  return null;
}

function readAll(): MilestoneMap {
  const storage = getStorage();
  if (!storage) return memoryFallback;
  try {
    const raw = storage.getItem(GOAL_MILESTONES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as MilestoneMap;
  } catch {
    return {};
  }
}

function writeAll(next: MilestoneMap): void {
  memoryFallback = next;
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(GOAL_MILESTONES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(GOAL_MILESTONES_UPDATED_EVENT));
    }
  } catch {
    // ignore non-DOM environments
  }
}

export function recordGoalMilestone(input: {
  sessionId: string;
  goalId: string;
  kind: GoalMilestoneKind;
  objective: string;
  reason?: string | null;
  turnsUsed?: number;
  tokensUsed?: number;
  timestamp?: number;
}): GoalMilestoneRecord {
  const timestamp = input.timestamp ?? Date.now();
  const record: GoalMilestoneRecord = {
    id: `gm_${timestamp}_${Math.random().toString(36).slice(2, 8)}`,
    sessionId: input.sessionId,
    goalId: input.goalId,
    kind: input.kind,
    objective: input.objective,
    reason: input.reason ?? null,
    turnsUsed: Math.max(0, Number(input.turnsUsed) || 0),
    tokensUsed: Math.max(0, Number(input.tokensUsed) || 0),
    timestamp,
  };
  const all = readAll();
  const existing = Array.isArray(all[input.sessionId]) ? all[input.sessionId] : [];
  const next = [...existing, record].slice(-MAX_MILESTONES_PER_SESSION);
  all[input.sessionId] = next;
  writeAll(all);
  return record;
}

export function listGoalMilestones(
  sessionId: string | null | undefined,
  options?: { includeDismissed?: boolean },
): GoalMilestoneRecord[] {
  if (!sessionId) return [];
  const all = readAll();
  const items = Array.isArray(all[sessionId]) ? all[sessionId] : [];
  if (options?.includeDismissed) return [...items];
  return items.filter((item) => !item.dismissed);
}

export function dismissGoalMilestone(sessionId: string, milestoneId: string): boolean {
  if (!sessionId || !milestoneId) return false;
  const all = readAll();
  const items = Array.isArray(all[sessionId]) ? all[sessionId] : [];
  let changed = false;
  const next = items.map((item) => {
    if (item.id === milestoneId && !item.dismissed) {
      changed = true;
      return { ...item, dismissed: true };
    }
    return item;
  });
  if (!changed) return false;
  all[sessionId] = next;
  writeAll(all);
  return true;
}

export function clearGoalMilestones(sessionId?: string): void {
  if (!sessionId) {
    writeAll({});
    return;
  }
  const all = readAll();
  if (!(sessionId in all)) return;
  delete all[sessionId];
  writeAll(all);
}
