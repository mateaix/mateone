import {
  readBrowserFallback,
  writeBrowserFallback,
  type BrowserFallbackState,
  type StoredWorkflowDagRecord,
  type StoredWorkflowRunRecord,
} from './localWorkspaceTypes';

const DEFAULT_OFFLINE_WORKFLOW_DEFINITION = JSON.stringify(
  {
    nodes: [
      { id: 'plan', label: 'Plan Task', nodeType: 'FAN_OUT' },
      { id: 'rust', label: 'Rust Audit', nodeType: 'AGENT' },
      { id: 'java', label: 'Java Audit', nodeType: 'TOOL' },
      { id: 'gate', label: 'Human Gate', nodeType: 'APPROVAL' },
      { id: 'ship', label: 'Merge & Ship', nodeType: 'MERGE' },
    ],
    edges: [
      { from: 'plan', to: 'rust' },
      { from: 'plan', to: 'java' },
      { from: 'rust', to: 'gate' },
      { from: 'java', to: 'gate' },
      { from: 'gate', to: 'ship' },
    ],
  },
  null,
  2,
);

function parseLocalWorkflowDefinition(definitionJson: string): {
  nodes: Array<{ id: string; label?: string; nodeType?: string }>;
  edges: Array<{ from: string; to: string }>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(definitionJson);
  } catch {
    throw new Error('Invalid DAG JSON syntax');
  }
  const obj = parsed as { nodes?: unknown; edges?: unknown } | null;
  if (!obj || !Array.isArray(obj.nodes) || obj.nodes.length === 0) {
    throw new Error('DAG definition must contain a non-empty nodes array');
  }
  const nodes = obj.nodes.map((n) => {
    const rec = n as { id?: unknown; label?: unknown; nodeType?: unknown };
    const id = String(rec?.id ?? '').trim();
    if (!id) throw new Error('Every DAG node must have a non-empty id');
    return {
      id,
      label: typeof rec.label === 'string' ? rec.label : id,
      nodeType: typeof rec.nodeType === 'string' ? rec.nodeType : 'AGENT',
    };
  });
  const edges = Array.isArray(obj.edges)
    ? obj.edges.map((e) => {
        const rec = e as { from?: unknown; to?: unknown };
        return {
          from: String(rec?.from ?? '').trim(),
          to: String(rec?.to ?? '').trim(),
        };
      })
    : [];
  return { nodes, edges };
}

function computeLocalDagWaves(definitionJson: string): {
  nodes: Array<{ id: string; label?: string; nodeType?: string }>;
  waves: string[][];
} {
  const { nodes, edges } = parseLocalWorkflowDefinition(definitionJson);
  const idSet = new Set(nodes.map((n) => n.id));
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of idSet) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const edge of edges) {
    if (!idSet.has(edge.from) || !idSet.has(edge.to)) {
      throw new Error(`Invalid edge ${edge.from} -> ${edge.to}: unknown node id`);
    }
    if (edge.from === edge.to) {
      throw new Error(`Self-loop detected on node ${edge.from}`);
    }
    adj.get(edge.from)!.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }
  const waves: string[][] = [];
  let queue = nodes.map((n) => n.id).filter((id) => (inDegree.get(id) ?? 0) === 0);
  let visited = 0;
  while (queue.length > 0) {
    waves.push(queue);
    const next: string[] = [];
    for (const u of queue) {
      visited += 1;
      for (const v of adj.get(u) ?? []) {
        const deg = (inDegree.get(v) ?? 0) - 1;
        inDegree.set(v, deg);
        if (deg === 0) next.push(v);
      }
    }
    queue = next;
  }
  if (visited !== nodes.length) {
    throw new Error('DAG contains a cycle');
  }
  return { nodes, waves };
}

function advanceLocalWorkflowWaves(
  waves: string[][],
  nodes: Array<{ id: string; nodeType?: string }>,
  states: Record<string, string>,
): string {
  const typeById = new Map(nodes.map((n) => [n.id, (n.nodeType ?? 'AGENT').toUpperCase()]));
  for (const wave of waves) {
    let anyPendingInWave = false;
    for (const nodeId of wave) {
      const st = states[nodeId] ?? 'PENDING';
      if (st === 'REJECTED') return 'REJECTED';
      if (st === 'WAITING_APPROVAL') return 'WAITING_APPROVAL';
      if (st === 'COMPLETED') continue;
      if (typeById.get(nodeId) === 'APPROVAL') {
        states[nodeId] = 'WAITING_APPROVAL';
        anyPendingInWave = true;
      } else {
        states[nodeId] = 'COMPLETED';
      }
    }
    if (anyPendingInWave) {
      return 'WAITING_APPROVAL';
    }
  }
  return 'COMPLETED';
}

function ensureLocalWorkflowsSeeded(db: BrowserFallbackState): BrowserFallbackState {
  if (Array.isArray(db.workflows)) return db;
  const now = Date.now();
  const seededDag: StoredWorkflowDagRecord = {
    id: 'wf_release_review',
    tenantId: null,
    accountId: 'local-device',
    name: 'Release Review',
    description: 'Topological fan-out review with human approval checkpoint',
    definitionJson: DEFAULT_OFFLINE_WORKFLOW_DEFINITION,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  db.workflows = [seededDag];
  db.workflowRuns = Array.isArray(db.workflowRuns) ? db.workflowRuns : [];
  writeBrowserFallback(db);
  return db;
}

export function handleLocalWorkflowApiRequest(
  path: string,
  method: string,
  body: Record<string, unknown>,
): { handled: true; data: unknown } | { handled: false } {
  if (path === '/api/v1/workflows') {
    const db = ensureLocalWorkflowsSeeded(readBrowserFallback());
    if (method === 'GET') {
      return { handled: true, data: db.workflows ?? [] };
    }
    if (method === 'POST') {
      const wfName = String(body.name ?? '').trim();
      const defJson = String(body.definitionJson ?? '').trim();
      if (!wfName || !defJson) {
        throw new Error('Workflow name and definitionJson are required');
      }
      computeLocalDagWaves(defJson);
      const now = Date.now();
      const created: StoredWorkflowDagRecord = {
        id: `wf_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        tenantId: null,
        accountId: 'local-device',
        name: wfName,
        description: body.description ? String(body.description).trim() : null,
        definitionJson: defJson,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      db.workflows = [created, ...(db.workflows ?? [])];
      writeBrowserFallback(db);
      return { handled: true, data: created };
    }
  }

  const wfDeleteMatch = path.match(/^\/api\/v1\/workflows\/([^/]+)$/);
  if (wfDeleteMatch && method === 'DELETE') {
    const wfId = decodeURIComponent(wfDeleteMatch[1]);
    const db = ensureLocalWorkflowsSeeded(readBrowserFallback());
    db.workflows = (db.workflows ?? []).filter((d) => d.id !== wfId);
    db.workflowRuns = (db.workflowRuns ?? []).filter((r) => r.dagId !== wfId);
    writeBrowserFallback(db);
    return { handled: true, data: { deleted: true } };
  }

  const wfRunsMatch = path.match(/^\/api\/v1\/workflows\/([^/]+)\/runs$/);
  if (wfRunsMatch) {
    const wfId = decodeURIComponent(wfRunsMatch[1]);
    const db = ensureLocalWorkflowsSeeded(readBrowserFallback());
    if (method === 'GET') {
      return {
        handled: true,
        data: (db.workflowRuns ?? [])
          .filter((r) => r.dagId === wfId)
          .sort((a, b) => b.createdAt - a.createdAt),
      };
    }
    if (method === 'POST') {
      const dag = (db.workflows ?? []).find((d) => d.id === wfId);
      if (!dag) throw new Error(`Workflow DAG not found: ${wfId}`);
      const { nodes, waves } = computeLocalDagWaves(dag.definitionJson);
      const nodeStates: Record<string, string> = {};
      for (const n of nodes) {
        nodeStates[n.id] = 'PENDING';
      }
      const runStatus = advanceLocalWorkflowWaves(waves, nodes, nodeStates);
      const now = Date.now();
      const run: StoredWorkflowRunRecord = {
        id: `run_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        dagId: dag.id,
        status: runStatus,
        nodeStatesJson: JSON.stringify(nodeStates),
        createdAt: now,
        finishedAt: runStatus === 'COMPLETED' ? now : null,
      };
      db.workflowRuns = [run, ...(db.workflowRuns ?? [])];
      writeBrowserFallback(db);
      return { handled: true, data: { run, waves, nodeStates } };
    }
  }

  const wfGetRunMatch = path.match(/^\/api\/v1\/workflows\/runs\/([^/]+)$/);
  if (wfGetRunMatch && method === 'GET') {
    const runId = decodeURIComponent(wfGetRunMatch[1]);
    const db = ensureLocalWorkflowsSeeded(readBrowserFallback());
    const run = (db.workflowRuns ?? []).find((r) => r.id === runId);
    if (!run) throw new Error(`Workflow run not found: ${runId}`);
    const dag = (db.workflows ?? []).find((d) => d.id === run.dagId);
    if (!dag) throw new Error(`Workflow DAG not found: ${run.dagId}`);
    const { waves } = computeLocalDagWaves(dag.definitionJson);
    const nodeStates = JSON.parse(run.nodeStatesJson || '{}') as Record<string, string>;
    return { handled: true, data: { run, waves, nodeStates } };
  }

  const wfApproveMatch = path.match(
    /^\/api\/v1\/workflows\/runs\/([^/]+)\/nodes\/([^/]+)\/approve$/,
  );
  if (wfApproveMatch && method === 'POST') {
    const runId = decodeURIComponent(wfApproveMatch[1]);
    const nodeId = decodeURIComponent(wfApproveMatch[2]);
    const db = ensureLocalWorkflowsSeeded(readBrowserFallback());
    const runs = db.workflowRuns ?? [];
    const idx = runs.findIndex((r) => r.id === runId);
    if (idx < 0) throw new Error(`Workflow run not found: ${runId}`);
    const run = runs[idx];
    const dag = (db.workflows ?? []).find((d) => d.id === run.dagId);
    if (!dag) throw new Error(`Workflow DAG not found: ${run.dagId}`);
    const { nodes, waves } = computeLocalDagWaves(dag.definitionJson);
    const nodeStates = JSON.parse(run.nodeStatesJson || '{}') as Record<string, string>;
    if (nodeStates[nodeId] !== 'WAITING_APPROVAL') {
      throw new Error(`Node is not awaiting approval: ${nodeId}`);
    }
    const approved = body.approved === undefined ? true : Boolean(body.approved);
    let nextStatus: string;
    if (approved) {
      nodeStates[nodeId] = 'COMPLETED';
      nextStatus = advanceLocalWorkflowWaves(waves, nodes, nodeStates);
    } else {
      nodeStates[nodeId] = 'REJECTED';
      nextStatus = 'REJECTED';
    }
    const now = Date.now();
    const updatedRun: StoredWorkflowRunRecord = {
      ...run,
      status: nextStatus,
      nodeStatesJson: JSON.stringify(nodeStates),
      finishedAt: nextStatus === 'COMPLETED' || nextStatus === 'REJECTED' ? now : null,
    };
    runs[idx] = updatedRun;
    db.workflowRuns = runs;
    writeBrowserFallback(db);
    return { handled: true, data: { run: updatedRun, waves, nodeStates } };
  }

  return { handled: false };
}
