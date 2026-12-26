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
  model?: string | null;
  credentialMode?: string | null;
  permissionMode?: string | null;
  reasoningEffort?: string | null;
  persistentSession?: boolean;
  targetSessionId?: string | null;
  preRunHook?: string | null;
  silentWhenIdle?: boolean;
  useWorktree?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface LocalScheduleRunRecord {
  id: string;
  scheduleId: string;
  scheduleName?: string;
  executionMode?: string;
  agentKind?: string;
  fireSource: string;
  status: string;
  phase: string;
  outputSummary: string | null;
  sessionId?: string | null;
  startedAt: number;
  finishedAt: number | null;
  durationMs?: number;
}

const SCHEDULES_KEY = 'mateone_local_schedules_v1';
const RUNS_KEY = 'mateone_local_schedule_runs_v1';
const SCHEDULE_TRIGGER_TIMEOUT_MS = 135_000;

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
  const [pathname, queryStr] = path.split('?');
  const params = new URLSearchParams(queryStr ?? '');

  if (pathname === '/api/v1/schedules' && method === 'GET') {
    const data = await withRuntimeOrBrowserFallback(
      () => runtimeStoreFetch<LocalScheduleRecord[]>('/v1/local-store/schedules'),
      () => readSchedules().sort((a, b) => b.updatedAt - a.updatedAt),
    );
    return { handled: true, data };
  }

  if (pathname === '/api/v1/schedules' && method === 'POST') {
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
          model: typeof body.model === 'string' && body.model.trim() ? body.model.trim() : null,
          credentialMode:
            typeof body.credentialMode === 'string' && body.credentialMode.trim()
              ? body.credentialMode.trim()
              : null,
          permissionMode:
            typeof body.permissionMode === 'string' && body.permissionMode.trim()
              ? body.permissionMode.trim()
              : null,
          reasoningEffort:
            typeof body.reasoningEffort === 'string' && body.reasoningEffort.trim()
              ? body.reasoningEffort.trim()
              : null,
          persistentSession: body.persistentSession === true,
          targetSessionId:
            typeof body.targetSessionId === 'string' && body.targetSessionId.trim()
              ? body.targetSessionId.trim()
              : null,
          preRunHook:
            typeof body.preRunHook === 'string' && body.preRunHook.trim()
              ? body.preRunHook.trim()
              : null,
          silentWhenIdle: body.silentWhenIdle === true,
          useWorktree: body.useWorktree === true,
          createdAt: now,
          updatedAt: now,
        };
        writeSchedules([record, ...readSchedules()]);
        return record;
      },
    );
    return { handled: true, data };
  }

  if (pathname === '/api/v1/schedules/runs' && method === 'GET') {
    const parsedLimit = Number(params.get('limit') ?? 200);
    const limit = Number.isFinite(parsedLimit)
      ? Math.max(1, Math.min(Math.floor(parsedLimit), 500))
      : 200;
    const data = await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch<LocalScheduleRunRecord[]>(
          `/v1/local-store/schedules/runs?limit=${limit}`,
        ),
      () => {
        const meta = new Map(readSchedules().map((s) => [s.id, s]));
        return readRuns()
          .map((r) => {
            const sched = meta.get(r.scheduleId);
            if (!sched) return r;
            return {
              ...r,
              scheduleName: r.scheduleName ?? sched.name,
              executionMode: r.executionMode ?? sched.executionMode,
              agentKind: r.agentKind ?? sched.agentKind,
            };
          })
          .sort((a, b) => b.startedAt - a.startedAt)
          .slice(0, limit);
      },
    );
    return { handled: true, data };
  }

  const abortRunMatch = pathname.match(/^\/api\/v1\/schedules\/runs\/([^/]+)\/abort$/);
  if (abortRunMatch && method === 'POST') {
    const runId = decodeURIComponent(abortRunMatch[1]);
    const data = await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch(
          `/v1/local-store/schedules/runs/${encodeURIComponent(runId)}/abort`,
          { method: 'POST' },
        ),
      () => {
        const runs = readRuns();
        const idx = runs.findIndex((r) => r.id === runId);
        if (idx >= 0) {
          runs[idx] = {
            ...runs[idx],
            status: 'aborted',
            phase: 'completed',
            outputSummary: 'Aborted by user',
            finishedAt: Date.now(),
          };
          writeRuns(runs);
          return { aborted: true, runId };
        }
        return { aborted: false, runId };
      },
    );
    return { handled: true, data };
  }

  const singleRunMatch = pathname.match(/^\/api\/v1\/schedules\/runs\/([^/]+)$/);
  if (singleRunMatch && method === 'DELETE') {
    const runId = decodeURIComponent(singleRunMatch[1]);
    const data = await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch(`/v1/local-store/schedules/runs/${encodeURIComponent(runId)}`, {
          method: 'DELETE',
        }),
      () => {
        writeRuns(readRuns().filter((r) => r.id !== runId));
        return { deleted: true };
      },
    );
    return { handled: true, data };
  }

  const runsMatch = pathname.match(/^\/api\/v1\/schedules\/([^/]+)\/runs$/);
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

  const statusMatch = pathname.match(/^\/api\/v1\/schedules\/([^/]+)\/status$/);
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

  const triggerMatch = pathname.match(/^\/api\/v1\/schedules\/([^/]+)\/trigger$/);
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
          scheduleName: schedule.name,
          executionMode: schedule.executionMode,
          agentKind: schedule.agentKind,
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

  const capMatch = pathname.match(/^\/api\/v1\/schedules\/([^/]+)\/validate-capabilities$/);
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

  const itemMatch = pathname.match(/^\/api\/v1\/schedules\/([^/]+)$/);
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
            model:
              'model' in body
                ? typeof body.model === 'string' && body.model.trim()
                  ? body.model.trim()
                  : null
                : cur.model,
            credentialMode:
              'credentialMode' in body
                ? typeof body.credentialMode === 'string' && body.credentialMode.trim()
                  ? body.credentialMode.trim()
                  : null
                : cur.credentialMode,
            permissionMode:
              'permissionMode' in body
                ? typeof body.permissionMode === 'string' && body.permissionMode.trim()
                  ? body.permissionMode.trim()
                  : null
                : cur.permissionMode,
            reasoningEffort:
              'reasoningEffort' in body
                ? typeof body.reasoningEffort === 'string' && body.reasoningEffort.trim()
                  ? body.reasoningEffort.trim()
                  : null
                : cur.reasoningEffort,
            persistentSession:
              typeof body.persistentSession === 'boolean'
                ? body.persistentSession
                : cur.persistentSession,
            targetSessionId:
              'targetSessionId' in body
                ? typeof body.targetSessionId === 'string' && body.targetSessionId.trim()
                  ? body.targetSessionId.trim()
                  : null
                : cur.targetSessionId,
            preRunHook:
              'preRunHook' in body
                ? typeof body.preRunHook === 'string' && body.preRunHook.trim()
                  ? body.preRunHook.trim()
                  : null
                : cur.preRunHook,
            silentWhenIdle:
              typeof body.silentWhenIdle === 'boolean'
                ? body.silentWhenIdle
                : cur.silentWhenIdle,
            useWorktree:
              typeof body.useWorktree === 'boolean'
                ? body.useWorktree
                : cur.useWorktree,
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
      const keepRuns = params.get('keepRuns') !== 'false';
      const data = await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(
            `/v1/local-store/schedules/${encodeURIComponent(id)}?keepRuns=${keepRuns}`,
            {
              method: 'DELETE',
            },
          ),
        () => {
          const schedules = readSchedules();
          const removed = schedules.find((s) => s.id === id);
          writeSchedules(schedules.filter((s) => s.id !== id));
          const runs = readRuns();
          if (keepRuns) {
            writeRuns(
              runs.map((r) =>
                r.scheduleId === id
                  ? {
                      ...r,
                      scheduleName: r.scheduleName ?? removed?.name,
                      executionMode: r.executionMode ?? removed?.executionMode,
                      agentKind: r.agentKind ?? removed?.agentKind,
                    }
                  : r,
              ),
            );
          } else {
            writeRuns(runs.filter((r) => r.scheduleId !== id));
          }
          return { deleted: true, keepRuns };
        },
      );
      return { handled: true, data };
    }
  }

  return { handled: false };
}
