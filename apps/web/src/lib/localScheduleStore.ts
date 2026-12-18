import { runtimeStoreFetch, withRuntimeOrBrowserFallback } from './localWorkspaceTypes';

export interface LocalScheduleRecord {
  id: string;
  accountId: string;
  name: string;
  cronExpr: string;
  agentKind: string;
  executionMode: string;
  workspaceKind: string;
  workingDir: string | null;
  promptOrCommand: string;
  webhookToken: string | null;
  status: string;
  consecutiveFailures?: number;
  nextRunAt: number | null;
  lastRunAt?: number | null;
  lastRunStatus?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface LocalScheduleRunRecord {
  id: string;
  scheduleId: string;
  fireSource: string;
  status: string;
  phase: string;
  outputSummary: string | null;
  startedAt: number;
  finishedAt: number | null;
  durationMs?: number;
}

const SCHEDULES_KEY = 'mateone_local_schedules_v1';
const RUNS_KEY = 'mateone_local_schedule_runs_v1';
const SCHEDULE_TRIGGER_TIMEOUT_MS = 35_000;

function readSchedules(): LocalScheduleRecord[] {
  try {
    const raw = localStorage.getItem(SCHEDULES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalScheduleRecord[]) : [];
  } catch {
    return [];
  }
}

function writeSchedules(items: LocalScheduleRecord[]): void {
  try {
    localStorage.setItem(SCHEDULES_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function readRuns(): LocalScheduleRunRecord[] {
  try {
    const raw = localStorage.getItem(RUNS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalScheduleRunRecord[]) : [];
  } catch {
    return [];
  }
}

function writeRuns(items: LocalScheduleRunRecord[]): void {
  try {
    localStorage.setItem(RUNS_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

export async function handleLocalScheduleApiRequest(
  path: string,
  method: string,
  body: Record<string, unknown>,
): Promise<{ handled: boolean; data?: unknown }> {
  if (path === '/api/v1/schedules' && method === 'GET') {
    const data = await withRuntimeOrBrowserFallback(
      () => runtimeStoreFetch<LocalScheduleRecord[]>('/v1/local-store/schedules'),
      () => readSchedules().sort((a, b) => b.updatedAt - a.updatedAt),
    );
    return { handled: true, data };
  }

  if (path === '/api/v1/schedules' && method === 'POST') {
    const data = await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch<LocalScheduleRecord>('/v1/local-store/schedules', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const now = Date.now();
        const record: LocalScheduleRecord = {
          id: makeId('lsch'),
          accountId: 'local',
          name: String(body.name ?? 'Untitled Schedule').trim() || 'Untitled Schedule',
          cronExpr: String(body.cronExpr ?? '0 9 * * 1-5').trim() || '0 9 * * 1-5',
          agentKind: String(body.agentKind ?? 'codex').trim() || 'codex',
          executionMode: String(body.executionMode ?? 'agent').trim() || 'agent',
          workspaceKind: String(body.workspaceKind ?? 'local').trim() || 'local',
          workingDir: typeof body.workingDir === 'string' && body.workingDir.trim() ? body.workingDir.trim() : '.',
          promptOrCommand: String(body.promptOrCommand ?? '').trim(),
          webhookToken: `wh_${Math.random().toString(36).slice(2, 14)}`,
          status: 'active',
          nextRunAt: now + 3_600_000,
          createdAt: now,
          updatedAt: now,
        };
        writeSchedules([record, ...readSchedules()]);
        return record;
      },
    );
    return { handled: true, data };
  }

  const runsMatch = path.match(/^\/api\/v1\/schedules\/([^/]+)\/runs$/);
  if (runsMatch && method === 'GET') {
    const rawId = runsMatch[1];
    const id = decodeURIComponent(rawId);
    const data = await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch<LocalScheduleRunRecord[]>(
          `/v1/local-store/schedules/${encodeURIComponent(id)}/runs`,
        ),
      () =>
        readRuns()
          .filter((r) => r.scheduleId === id)
          .sort((a, b) => b.startedAt - a.startedAt),
    );
    return { handled: true, data };
  }

  const statusMatch = path.match(/^\/api\/v1\/schedules\/([^/]+)\/status$/);
  if (statusMatch && method === 'PATCH') {
    const id = decodeURIComponent(statusMatch[1]);
    const nextStatus = String(body.status ?? 'active');
    const data = await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch<LocalScheduleRecord>(
          `/v1/local-store/schedules/${encodeURIComponent(id)}/status`,
          {
            method: 'PATCH',
            body: JSON.stringify({ status: nextStatus }),
          },
        ),
      () => {
        const items = readSchedules();
        const idx = items.findIndex((s) => s.id === id);
        if (idx < 0) throw new Error('Schedule not found');
        const updated: LocalScheduleRecord = {
          ...items[idx],
          status: nextStatus,
          updatedAt: Date.now(),
        };
        items[idx] = updated;
        writeSchedules(items);
        return updated;
      },
    );
    return { handled: true, data };
  }

  const triggerMatch = path.match(/^\/api\/v1\/schedules\/([^/]+)\/trigger$/);
  if (triggerMatch && method === 'POST') {
    const id = decodeURIComponent(triggerMatch[1]);
    const data = await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch<LocalScheduleRunRecord>(
          `/v1/local-store/schedules/${encodeURIComponent(id)}/trigger`,
          {
            method: 'POST',
            body: JSON.stringify(body),
          },
          SCHEDULE_TRIGGER_TIMEOUT_MS,
        ),
      () => {
        const schedule = readSchedules().find((s) => s.id === id);
        if (!schedule) throw new Error('Schedule not found');
        const now = Date.now();
        const precheckPassed = body.precheckPassed !== false;
        const worktreeHibernated = body.worktreeHibernated === true;
        const status = !precheckPassed
          ? 'skipped_precheck'
          : worktreeHibernated
            ? 'hibernated'
            : 'succeeded';
        const run: LocalScheduleRunRecord = {
          id: makeId('lrun'),
          scheduleId: id,
          fireSource: String(body.fireSource ?? 'manual'),
          status,
          phase: 'completed',
          outputSummary:
            status === 'skipped_precheck'
              ? 'Precheck skipped (local sandbox policy)'
              : status === 'hibernated'
                ? 'Deferred while worktree hibernated'
                : `Local offline run completed for ${schedule.agentKind}: ${schedule.name}`,
          startedAt: now,
          finishedAt: now + 120,
        };
        writeRuns([run, ...readRuns()].slice(0, 200));
        return run;
      },
    );
    return { handled: true, data };
  }

  const capMatch = path.match(/^\/api\/v1\/schedules\/([^/]+)\/validate-capabilities$/);
  if (capMatch && method === 'POST') {
    const id = decodeURIComponent(capMatch[1]);
    const caps = Array.isArray(body.capabilities)
      ? body.capabilities.map((c) => String(c).trim()).filter(Boolean)
      : [];
    const data = await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch(
          `/v1/local-store/schedules/${encodeURIComponent(id)}/validate-capabilities`,
          {
            method: 'POST',
            body: JSON.stringify({ capabilities: caps }),
          },
        ),
      () => {
        const granted: string[] = [];
        const denied: string[] = [];
        for (const c of caps) {
          if (/(sudo|root|rm\.|shell\.unsafe|system\.wipe|system\.admin|network\.unrestricted)/i.test(c)) {
            denied.push(c);
          } else {
            granted.push(c);
          }
        }
        return {
          allowed: denied.length === 0,
          granted,
          denied,
          reason:
            denied.length > 0
              ? `Blocked high-risk capabilities in local offline policy: ${denied.join(', ')}`
              : `All ${granted.length} requested capabilities granted under local offline sandbox.`,
        };
      },
    );
    return { handled: true, data };
  }

  const itemMatch = path.match(/^\/api\/v1\/schedules\/([^/]+)$/);
  if (itemMatch) {
    const id = decodeURIComponent(itemMatch[1]);
    if (method === 'PUT') {
      const data = await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch<LocalScheduleRecord>(
            `/v1/local-store/schedules/${encodeURIComponent(id)}`,
            {
              method: 'PUT',
              body: JSON.stringify(body),
            },
          ),
        () => {
          const items = readSchedules();
          const idx = items.findIndex((s) => s.id === id);
          if (idx < 0) throw new Error('Schedule not found');
          const cur = items[idx];
          const updated: LocalScheduleRecord = {
            ...cur,
            name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : cur.name,
            cronExpr: typeof body.cronExpr === 'string' && body.cronExpr.trim() ? body.cronExpr.trim() : cur.cronExpr,
            agentKind: typeof body.agentKind === 'string' && body.agentKind.trim() ? body.agentKind.trim() : cur.agentKind,
            executionMode:
              typeof body.executionMode === 'string' && body.executionMode.trim()
                ? body.executionMode.trim()
                : cur.executionMode,
            workingDir: typeof body.workingDir === 'string' ? body.workingDir.trim() || '.' : cur.workingDir,
            promptOrCommand:
              typeof body.promptOrCommand === 'string' && body.promptOrCommand.trim()
                ? body.promptOrCommand.trim()
                : cur.promptOrCommand,
            updatedAt: Date.now(),
          };
          items[idx] = updated;
          writeSchedules(items);
          return updated;
        },
      );
      return { handled: true, data };
    }
    if (method === 'DELETE') {
      const data = await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(`/v1/local-store/schedules/${encodeURIComponent(id)}`, {
            method: 'DELETE',
          }),
        () => {
          writeSchedules(readSchedules().filter((s) => s.id !== id));
          writeRuns(readRuns().filter((r) => r.scheduleId !== id));
          return { deleted: true };
        },
      );
      return { handled: true, data };
    }
  }

  return { handled: false };
}
