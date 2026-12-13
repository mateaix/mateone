import {
  readBrowserFallback,
  runtimeStoreFetch,
  withRuntimeOrBrowserFallback,
  writeBrowserFallback,
} from './localWorkspaceTypes';

export interface StoredOrcaTeam {
  id: string;
  sessionId: string;
  accountId: string;
  title: string;
  leadHarness: string;
  status: string;
  lastSynthesis?: string | null;
  lastSynthesisAtMs?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface StoredOrcaWorker {
  id: string;
  teamId: string;
  name: string;
  role: string;
  harnessKind: string;
  modelId: string | null;
  worktreePath: string | null;
  worktreeBranch?: string | null;
  hostDeviceId: string | null;
  permissionMode?: string;
  companionId?: string | null;
  status: string;
  assignedTask?: string | null;
  attentionAckAt: number | null;
  lastReportText: string | null;
  needsAttention: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StoredOrcaMessage {
  id: string;
  teamId: string;
  workerId?: string | null;
  senderName: string;
  kind: 'plan' | 'dispatch' | 'report' | 'question' | 'gate' | 'synthesis' | 'system';
  content: string;
  gateStatus?: 'pending' | 'approved' | 'rejected' | null;
  createdAtMs: number;
}

export interface StoredOrcaSavedTeam {
  id: string;
  accountId: string;
  name: string;
  topologyJson: string;
  createdAt: number;
}

export async function handleLocalOrcaApiRequest(
  path: string,
  method: string,
  body: Record<string, unknown>,
): Promise<{ handled: boolean; data?: unknown }> {
  if (path === '/api/v1/orca/teams' && method === 'GET') {
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () => runtimeStoreFetch('/v1/orca/teams'),
        () => readBrowserFallback().orcaTeams ?? [],
      ),
    };
  }

  if (path === '/api/v1/orca/teams' && method === 'POST') {
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch('/v1/orca/teams', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: body.sessionId ?? '',
              title: body.title ?? 'Orca Team',
              leadHarness: body.leadHarness ?? 'claude-code',
            }),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const team: StoredOrcaTeam = {
            id: `lorca_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
            sessionId: String(body.sessionId || `sess_orca_${now.toString(36)}`).trim(),
            accountId: 'local',
            title: String(body.title || 'Orca Team').trim(),
            leadHarness: String(body.leadHarness || 'claude-code').trim(),
            status: 'active',
            createdAt: now,
            updatedAt: now,
          };
          db.orcaTeams = [team, ...(db.orcaTeams ?? [])];
          writeBrowserFallback(db);
          return team;
        },
      ),
    };
  }

  const teamDetailMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)$/);
  if (teamDetailMatch) {
    const tid = decodeURIComponent(teamDetailMatch[1]);
    if (method === 'GET') {
      return {
        handled: true,
        data: await withRuntimeOrBrowserFallback(
          () => runtimeStoreFetch(`/v1/orca/teams/${encodeURIComponent(tid)}`),
          () => {
            const db = readBrowserFallback();
            const team = (db.orcaTeams ?? []).find((t) => t.id === tid);
            if (!team) throw new Error('Orca team not found');
            const workers = (db.orcaWorkers ?? []).filter((w) => w.teamId === tid);
            return { team, workers, messages: [], lastSynthesis: null, lastSynthesisAtMs: null };
          },
        ),
      };
    }
    if (method === 'DELETE') {
      return {
        handled: true,
        data: await withRuntimeOrBrowserFallback(
          () =>
            runtimeStoreFetch(`/v1/orca/teams/${encodeURIComponent(tid)}`, {
              method: 'DELETE',
            }),
          () => {
            const db = readBrowserFallback();
            db.orcaTeams = (db.orcaTeams ?? []).filter((t) => t.id !== tid);
            db.orcaWorkers = (db.orcaWorkers ?? []).filter((w) => w.teamId !== tid);
            writeBrowserFallback(db);
            return { deleted: true };
          },
        ),
      };
    }
  }

  const spawnMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)\/workers$/);
  if (spawnMatch && method === 'POST') {
    const tid = decodeURIComponent(spawnMatch[1]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(`/v1/orca/teams/${encodeURIComponent(tid)}/workers`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const worker: StoredOrcaWorker = {
            id: `lwrk_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
            teamId: tid,
            name: String(body.name || 'worker').trim(),
            role: String(body.role || 'implementer').trim(),
            harnessKind: String(body.harnessKind || 'codex').trim(),
            modelId: (body.modelId as string | undefined) || null,
            worktreePath: (body.worktreePath as string | undefined) || null,
            hostDeviceId: (body.hostDeviceId as string | undefined) || null,
            permissionMode: String(body.permissionMode || 'default'),
            companionId: (body.companionId as string | undefined) || null,
            status: 'waiting',
            attentionAckAt: null,
            lastReportText: null,
            needsAttention: false,
            createdAt: now,
            updatedAt: now,
          };
          db.orcaWorkers = [...(db.orcaWorkers ?? []), worker];
          writeBrowserFallback(db);
          return worker;
        },
      ),
    };
  }

  const workerPatchMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)\/workers\/([^/]+)$/);
  if (workerPatchMatch) {
    const tid = decodeURIComponent(workerPatchMatch[1]);
    const wid = decodeURIComponent(workerPatchMatch[2]);
    if (method === 'PATCH' || method === 'PUT') {
      return {
        handled: true,
        data: await withRuntimeOrBrowserFallback(
          () =>
            runtimeStoreFetch(
              `/v1/orca/teams/${encodeURIComponent(tid)}/workers/${encodeURIComponent(wid)}`,
              { method: 'PATCH', body: JSON.stringify(body) },
            ),
          () => {
            const db = readBrowserFallback();
            const now = Date.now();
            let updated: StoredOrcaWorker | null = null;
            db.orcaWorkers = (db.orcaWorkers ?? []).map((w) => {
              if (w.teamId !== tid || w.id !== wid) return w;
              updated = {
                ...w,
                worktreePath:
                  typeof body.worktreePath === 'string' ? body.worktreePath : w.worktreePath,
                permissionMode:
                  typeof body.permissionMode === 'string' ? body.permissionMode : w.permissionMode,
                hostDeviceId:
                  typeof body.hostDeviceId === 'string' ? body.hostDeviceId : w.hostDeviceId,
                status: typeof body.status === 'string' ? body.status : w.status,
                updatedAt: now,
              };
              return updated;
            });
            writeBrowserFallback(db);
            return updated;
          },
        ),
      };
    }
    if (method === 'DELETE') {
      return {
        handled: true,
        data: await withRuntimeOrBrowserFallback(
          () =>
            runtimeStoreFetch(
              `/v1/orca/teams/${encodeURIComponent(tid)}/workers/${encodeURIComponent(wid)}`,
              { method: 'DELETE' },
            ),
          () => {
            const db = readBrowserFallback();
            db.orcaWorkers = (db.orcaWorkers ?? []).filter(
              (w) => !(w.teamId === tid && w.id === wid),
            );
            writeBrowserFallback(db);
            return { removed: true };
          },
        ),
      };
    }
  }

  const dispatchMatch = path.match(
    /^\/api\/v1\/orca\/teams\/([^/]+)\/workers\/([^/]+)\/dispatch$/,
  );
  if (dispatchMatch && method === 'POST') {
    const tid = decodeURIComponent(dispatchMatch[1]);
    const wid = decodeURIComponent(dispatchMatch[2]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(
            `/v1/orca/teams/${encodeURIComponent(tid)}/workers/${encodeURIComponent(wid)}/dispatch`,
            { method: 'POST', body: JSON.stringify(body) },
          ),
        () => ({ ok: true }),
      ),
    };
  }

  const reportMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)\/workers\/([^/]+)\/report$/);
  if (reportMatch && method === 'POST') {
    const tid = decodeURIComponent(reportMatch[1]);
    const wid = decodeURIComponent(reportMatch[2]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(
            `/v1/orca/teams/${encodeURIComponent(tid)}/workers/${encodeURIComponent(wid)}/report`,
            {
              method: 'POST',
              body: JSON.stringify({
                summary: body.reportText ?? body.summary ?? '',
                status: body.status ?? 'done',
              }),
            },
          ),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          let updated: StoredOrcaWorker | null = null;
          db.orcaWorkers = (db.orcaWorkers ?? []).map((w) => {
            if (w.teamId !== tid || w.id !== wid) return w;
            updated = {
              ...w,
              status: String(body.status || 'done'),
              lastReportText: String(body.reportText || body.summary || ''),
              needsAttention: true,
              updatedAt: now,
            };
            return updated;
          });
          writeBrowserFallback(db);
          return updated;
        },
      ),
    };
  }

  const ackMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)\/workers\/([^/]+)\/ack$/);
  if (ackMatch && method === 'POST') {
    const tid = decodeURIComponent(ackMatch[1]);
    const wid = decodeURIComponent(ackMatch[2]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(
            `/v1/orca/teams/${encodeURIComponent(tid)}/workers/${encodeURIComponent(wid)}/ack`,
            { method: 'POST' },
          ),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          let updated: StoredOrcaWorker | null = null;
          db.orcaWorkers = (db.orcaWorkers ?? []).map((w) => {
            if (w.teamId !== tid || w.id !== wid) return w;
            updated = { ...w, needsAttention: false, attentionAckAt: now, updatedAt: now };
            return updated;
          });
          writeBrowserFallback(db);
          return updated;
        },
      ),
    };
  }

  const messagesMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)\/messages$/);
  if (messagesMatch && method === 'POST') {
    const tid = decodeURIComponent(messagesMatch[1]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(`/v1/orca/teams/${encodeURIComponent(tid)}/messages`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => ({ id: `omsg_${Date.now()}`, teamId: tid, ...body }),
      ),
    };
  }

  const gateResolveMatch = path.match(
    /^\/api\/v1\/orca\/teams\/([^/]+)\/gates\/([^/]+)\/resolve$/,
  );
  if (gateResolveMatch && method === 'POST') {
    const tid = decodeURIComponent(gateResolveMatch[1]);
    const mid = decodeURIComponent(gateResolveMatch[2]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(
            `/v1/orca/teams/${encodeURIComponent(tid)}/gates/${encodeURIComponent(mid)}/resolve`,
            { method: 'POST', body: JSON.stringify(body) },
          ),
        () => ({ id: mid, gateStatus: body.approved ? 'approved' : 'rejected' }),
      ),
    };
  }

  const synthesisMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)\/synthesis$/);
  if (synthesisMatch && method === 'POST') {
    const tid = decodeURIComponent(synthesisMatch[1]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(`/v1/orca/teams/${encodeURIComponent(tid)}/synthesis`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => ({ ok: true }),
      ),
    };
  }

  if (path === '/api/v1/orca/worktree/merge' && method === 'POST') {
    return {
      handled: true,
      data: await runtimeStoreFetch('/v1/orca/worktree/merge', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    };
  }

  if (path === '/api/v1/orca/saved-teams' && method === 'GET') {
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () => runtimeStoreFetch('/v1/orca/saved-teams'),
        () => readBrowserFallback().orcaSavedTeams ?? [],
      ),
    };
  }

  if (path === '/api/v1/orca/saved-teams' && method === 'POST') {
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch('/v1/orca/saved-teams', {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const preset: StoredOrcaSavedTeam = {
            id: `lpreset_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
            accountId: 'local',
            name: String(body.name || 'Saved Team').trim(),
            topologyJson: String(body.topologyJson || '{}'),
            createdAt: now,
          };
          db.orcaSavedTeams = [preset, ...(db.orcaSavedTeams ?? [])];
          writeBrowserFallback(db);
          return preset;
        },
      ),
    };
  }

  const launchMatch = path.match(/^\/api\/v1\/orca\/saved-teams\/([^/]+)\/launch$/);
  if (launchMatch && method === 'POST') {
    const pid = decodeURIComponent(launchMatch[1]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        async () => {
          const presets = await runtimeStoreFetch<StoredOrcaSavedTeam[]>('/v1/orca/saved-teams');
          const preset = presets.find((p) => p.id === pid);
          if (!preset) throw new Error('Preset not found');
          const topo = JSON.parse(preset.topologyJson || '{}') as {
            leadHarness?: string;
            workers?: Array<{
              name: string;
              role?: string;
              harnessKind?: string;
              modelId?: string;
              permissionMode?: string;
            }>;
          };
          const team = await runtimeStoreFetch<StoredOrcaTeam>('/v1/orca/teams', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: String(body.sessionId || `sess_orca_${Date.now().toString(36)}`),
              title: preset.name,
              leadHarness: topo.leadHarness || 'claude-code',
            }),
          });
          const workers = await Promise.all(
            (topo.workers ?? []).map((w) =>
              runtimeStoreFetch<StoredOrcaWorker>(
                `/v1/orca/teams/${encodeURIComponent(team.id)}/workers`,
                {
                  method: 'POST',
                  body: JSON.stringify({
                    name: w.name,
                    role: w.role || 'implementer',
                    harnessKind: w.harnessKind || 'codex',
                    modelId: w.modelId,
                    permissionMode: w.permissionMode,
                  }),
                },
              ),
            ),
          );
          return { team, workers, messages: [] };
        },
        () => {
          const db = readBrowserFallback();
          const preset = (db.orcaSavedTeams ?? []).find((p) => p.id === pid);
          if (!preset) throw new Error('Preset not found');
          const topo = JSON.parse(preset.topologyJson || '{}') as {
            leadHarness?: string;
            workers?: Array<{ name: string; role?: string; harnessKind?: string; modelId?: string }>;
          };
          const now = Date.now();
          const team: StoredOrcaTeam = {
            id: `lorca_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
            sessionId: String(body.sessionId || `sess_orca_${now.toString(36)}`).trim(),
            accountId: 'local',
            title: preset.name,
            leadHarness: topo.leadHarness || 'claude-code',
            status: 'active',
            createdAt: now,
            updatedAt: now,
          };
          const spawned: StoredOrcaWorker[] = (topo.workers ?? []).map((w, i) => ({
            id: `lwrk_${i}_${now.toString(36)}`,
            teamId: team.id,
            name: w.name,
            role: w.role || 'implementer',
            harnessKind: w.harnessKind || 'codex',
            modelId: w.modelId || null,
            worktreePath: null,
            hostDeviceId: null,
            permissionMode: 'default',
            status: 'waiting',
            attentionAckAt: null,
            lastReportText: null,
            needsAttention: false,
            createdAt: now,
            updatedAt: now,
          }));
          db.orcaTeams = [team, ...(db.orcaTeams ?? [])];
          db.orcaWorkers = [...(db.orcaWorkers ?? []), ...spawned];
          writeBrowserFallback(db);
          return { team, workers: spawned, messages: [] };
        },
      ),
    };
  }

  const presetDeleteMatch = path.match(/^\/api\/v1\/orca\/saved-teams\/([^/]+)$/);
  if (presetDeleteMatch && method === 'DELETE') {
    const pid = decodeURIComponent(presetDeleteMatch[1]);
    return {
      handled: true,
      data: await withRuntimeOrBrowserFallback(
        () =>
          runtimeStoreFetch(`/v1/orca/saved-teams/${encodeURIComponent(pid)}`, {
            method: 'DELETE',
          }),
        () => {
          const db = readBrowserFallback();
          db.orcaSavedTeams = (db.orcaSavedTeams ?? []).filter((p) => p.id !== pid);
          writeBrowserFallback(db);
          return undefined;
        },
      ),
    };
  }

  return { handled: false };
}
