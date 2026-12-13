import {
  readBrowserFallback,
  writeBrowserFallback,
} from './localWorkspaceTypes';

export interface StoredOrcaTeam {
  id: string;
  sessionId: string;
  accountId: string;
  title: string;
  leadHarness: string;
  status: string;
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
  hostDeviceId: string | null;
  status: string;
  attentionAckAt: number | null;
  lastReportText: string | null;
  needsAttention: boolean;
  createdAt: number;
  updatedAt: number;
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
    return { handled: true, data: readBrowserFallback().orcaTeams ?? [] };
  }

  if (path === '/api/v1/orca/teams' && method === 'POST') {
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
    return { handled: true, data: team };
  }

  const teamDetailMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)$/);
  if (teamDetailMatch && method === 'GET') {
    const tid = decodeURIComponent(teamDetailMatch[1]);
    const db = readBrowserFallback();
    const team = (db.orcaTeams ?? []).find((t) => t.id === tid);
    if (!team) throw new Error('Orca team not found');
    const workers = (db.orcaWorkers ?? []).filter((w) => w.teamId === tid);
    return { handled: true, data: { team, workers } };
  }

  const spawnMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)\/workers$/);
  if (spawnMatch && method === 'POST') {
    const tid = decodeURIComponent(spawnMatch[1]);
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
      status: 'ready',
      attentionAckAt: null,
      lastReportText: null,
      needsAttention: false,
      createdAt: now,
      updatedAt: now,
    };
    db.orcaWorkers = [...(db.orcaWorkers ?? []), worker];
    writeBrowserFallback(db);
    return { handled: true, data: worker };
  }

  const workerPatchMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)\/workers\/([^/]+)$/);
  if (workerPatchMatch && (method === 'PATCH' || method === 'PUT')) {
    const tid = decodeURIComponent(workerPatchMatch[1]);
    const wid = decodeURIComponent(workerPatchMatch[2]);
    const db = readBrowserFallback();
    const now = Date.now();
    let updated: StoredOrcaWorker | null = null;
    db.orcaWorkers = (db.orcaWorkers ?? []).map((w) => {
      if (w.teamId !== tid || w.id !== wid) return w;
      updated = {
        ...w,
        worktreePath:
          typeof body.worktreePath === 'string' ? body.worktreePath : w.worktreePath,
        status: typeof body.status === 'string' ? body.status : w.status,
        updatedAt: now,
      };
      return updated;
    });
    writeBrowserFallback(db);
    return { handled: true, data: updated };
  }

  const reportMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)\/workers\/([^/]+)\/report$/);
  if (reportMatch && method === 'POST') {
    const tid = decodeURIComponent(reportMatch[1]);
    const wid = decodeURIComponent(reportMatch[2]);
    const db = readBrowserFallback();
    const now = Date.now();
    let updated: StoredOrcaWorker | null = null;
    db.orcaWorkers = (db.orcaWorkers ?? []).map((w) => {
      if (w.teamId !== tid || w.id !== wid) return w;
      updated = {
        ...w,
        status: String(body.status || 'done'),
        lastReportText: String(body.reportText || ''),
        needsAttention: true,
        updatedAt: now,
      };
      return updated;
    });
    writeBrowserFallback(db);
    return { handled: true, data: updated };
  }

  const ackMatch = path.match(/^\/api\/v1\/orca\/teams\/([^/]+)\/workers\/([^/]+)\/ack$/);
  if (ackMatch && method === 'POST') {
    const tid = decodeURIComponent(ackMatch[1]);
    const wid = decodeURIComponent(ackMatch[2]);
    const db = readBrowserFallback();
    const now = Date.now();
    let updated: StoredOrcaWorker | null = null;
    db.orcaWorkers = (db.orcaWorkers ?? []).map((w) => {
      if (w.teamId !== tid || w.id !== wid) return w;
      updated = {
        ...w,
        needsAttention: false,
        attentionAckAt: now,
        updatedAt: now,
      };
      return updated;
    });
    writeBrowserFallback(db);
    return { handled: true, data: updated };
  }

  if (path === '/api/v1/orca/saved-teams' && method === 'GET') {
    return { handled: true, data: readBrowserFallback().orcaSavedTeams ?? [] };
  }

  if (path === '/api/v1/orca/saved-teams' && method === 'POST') {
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
    return { handled: true, data: preset };
  }

  const launchMatch = path.match(/^\/api\/v1\/orca\/saved-teams\/([^/]+)\/launch$/);
  if (launchMatch && method === 'POST') {
    const pid = decodeURIComponent(launchMatch[1]);
    const db = readBrowserFallback();
    const preset = (db.orcaSavedTeams ?? []).find((p) => p.id === pid);
    if (!preset) throw new Error('Preset not found');
    const topo = JSON.parse(preset.topologyJson || '{}') as {
      leadHarness?: string;
      workers?: Array<{
        name: string;
        role?: string;
        harnessKind?: string;
        modelId?: string;
      }>;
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
      status: 'ready',
      attentionAckAt: null,
      lastReportText: null,
      needsAttention: false,
      createdAt: now,
      updatedAt: now,
    }));
    db.orcaTeams = [team, ...(db.orcaTeams ?? [])];
    db.orcaWorkers = [...(db.orcaWorkers ?? []), ...spawned];
    writeBrowserFallback(db);
    return { handled: true, data: { team, workers: spawned } };
  }

  const presetDeleteMatch = path.match(/^\/api\/v1\/orca\/saved-teams\/([^/]+)$/);
  if (presetDeleteMatch && method === 'DELETE') {
    const pid = decodeURIComponent(presetDeleteMatch[1]);
    const db = readBrowserFallback();
    db.orcaSavedTeams = (db.orcaSavedTeams ?? []).filter((p) => p.id !== pid);
    writeBrowserFallback(db);
    return { handled: true, data: undefined };
  }

  return { handled: false };
}
