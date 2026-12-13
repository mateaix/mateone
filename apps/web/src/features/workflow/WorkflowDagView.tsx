import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, GitFork, Play, Plus, RefreshCw, ShieldAlert, Trash2, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';

interface WorkflowDag {
  id: string;
  tenantId: string | null;
  accountId: string;
  name: string;
  description: string | null;
  definitionJson: string;
  status: string;
  createdAt: number;
  updatedAt: number;
}

interface WorkflowRun {
  id: string;
  dagId: string;
  status: string;
  nodeStatesJson: string;
  createdAt: number;
  finishedAt: number | null;
}

interface WorkflowRunView {
  run: WorkflowRun;
  waves: string[][];
  nodeStates: Record<string, string>;
}

interface ParsedNode {
  id: string;
  label?: string;
  nodeType?: string;
}

interface ParsedEdge {
  from: string;
  to: string;
}

const DEFAULT_DAG_PRESET = JSON.stringify(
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

function parseDefinitionSafe(jsonText: string): { nodes: ParsedNode[]; edges: ParsedEdge[] } {
  try {
    const parsed = JSON.parse(jsonText) as { nodes?: ParsedNode[]; edges?: ParsedEdge[] };
    return {
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
      edges: Array.isArray(parsed.edges) ? parsed.edges : [],
    };
  } catch {
    return { nodes: [], edges: [] };
  }
}

export function WorkflowDagView() {
  const { t } = useI18n();
  const [dags, setDags] = useState<WorkflowDag[]>([]);
  const [selectedDagId, setSelectedDagId] = useState<string | null>(null);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [activeRun, setActiveRun] = useState<WorkflowRunView | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [definitionJson, setDefinitionJson] = useState(DEFAULT_DAG_PRESET);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const selectedDag = useMemo(
    () => dags.find((d) => d.id === selectedDagId) ?? dags[0] ?? null,
    [dags, selectedDagId],
  );

  const loadDags = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiRequest<WorkflowDag[]>('/api/v1/workflows');
      setDags(list);
      if (list.length > 0 && !selectedDagId) {
        setSelectedDagId(list[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load workflows');
    } finally {
      setLoading(false);
    }
  }, [selectedDagId]);

  useEffect(() => {
    void loadDags();
  }, [loadDags]);

  useEffect(() => {
    if (!selectedDag) {
      setRuns([]);
      return;
    }
    apiRequest<WorkflowRun[]>(`/api/v1/workflows/${selectedDag.id}/runs`)
      .then(setRuns)
      .catch(() => setRuns([]));
  }, [selectedDag]);

  async function handleCreateDag(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const created = await apiRequest<WorkflowDag>('/api/v1/workflows', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description: description || null,
          definitionJson,
        }),
      });
      setName('');
      setDescription('');
      setSelectedDagId(created.id);
      await loadDags();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create workflow DAG');
    }
  }

  async function handleDeleteDag(id: string) {
    await apiRequest<void>(`/api/v1/workflows/${id}`, { method: 'DELETE' });
    if (selectedDagId === id) {
      setSelectedDagId(null);
      setActiveRun(null);
    }
    await loadDags();
  }

  async function handleStartRun(dagId: string) {
    setError(null);
    try {
      const view = await apiRequest<WorkflowRunView>(`/api/v1/workflows/${dagId}/runs`, {
        method: 'POST',
      });
      setActiveRun(view);
      const list = await apiRequest<WorkflowRun[]>(`/api/v1/workflows/${dagId}/runs`);
      setRuns(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to execute DAG');
    }
  }

  async function handleOpenRun(runId: string) {
    const view = await apiRequest<WorkflowRunView>(`/api/v1/workflows/runs/${runId}`);
    setActiveRun(view);
  }

  async function handleApproveNode(nodeId: string, approved: boolean) {
    if (!activeRun) return;
    setError(null);
    try {
      const updated = await apiRequest<WorkflowRunView>(
        `/api/v1/workflows/runs/${activeRun.run.id}/nodes/${encodeURIComponent(nodeId)}/approve`,
        {
          method: 'POST',
          body: JSON.stringify({ approved }),
        },
      );
      setActiveRun(updated);
      if (selectedDag) {
        const list = await apiRequest<WorkflowRun[]>(`/api/v1/workflows/${selectedDag.id}/runs`);
        setRuns(list);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Approval update failed');
    }
  }

  const parsedGraph = useMemo(
    () => (selectedDag ? parseDefinitionSafe(selectedDag.definitionJson) : { nodes: [], edges: [] }),
    [selectedDag],
  );

  const nodePositions = useMemo(() => {
    const positions: Record<string, { x: number; y: number }> = {};
    const waves = activeRun?.waves;
    if (waves && waves.length > 0) {
      waves.forEach((wave, col) => {
        wave.forEach((nodeId, row) => {
          positions[nodeId] = { x: 60 + col * 145, y: 45 + row * 72 };
        });
      });
    } else {
      parsedGraph.nodes.forEach((n, idx) => {
        positions[n.id] = { x: 60 + (idx % 4) * 145, y: 45 + Math.floor(idx / 4) * 72 };
      });
    }
    return positions;
  }, [activeRun, parsedGraph.nodes]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <GitFork className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
            {t('view.workflows.title')}
          </h2>
          <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            Topological fan-out/merge execution waves with human-in-the-loop approval checkpoints.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadDags()}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {t('common.refresh')}
        </button>
      </div>

      {error && (
        <div
          className="rounded-lg border px-3 py-2 text-xs"
          style={{
            backgroundColor: 'rgba(239,68,68,0.12)',
            borderColor: 'rgba(239,68,68,0.35)',
            color: '#fca5a5',
          }}
        >
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {selectedDag ? (
            <div
              className="space-y-4 rounded-xl border p-4"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {selectedDag.name}
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    {selectedDag.description ?? 'No description'} • {parsedGraph.nodes.length} nodes · {parsedGraph.edges.length} edges
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleStartRun(selectedDag.id)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                  >
                    <Play className="h-3.5 w-3.5" />
                    Execute Run
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteDag(selectedDag.id)}
                    className="rounded-lg p-1.5 text-xs"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    title="Delete DAG"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div
                className="overflow-x-auto rounded-lg border p-3"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
              >
                <svg viewBox="0 0 760 220" className="min-w-[600px] w-full">
                  {parsedGraph.edges.map((edge, idx) => {
                    const from = nodePositions[edge.from];
                    const to = nodePositions[edge.to];
                    if (!from || !to) return null;
                    return (
                      <line
                        key={idx}
                        x1={from.x + 48}
                        y1={from.y + 18}
                        x2={to.x}
                        y2={to.y + 18}
                        stroke="var(--mo-border-default)"
                        strokeWidth={2}
                      />
                    );
                  })}
                  {parsedGraph.nodes.map((node) => {
                    const pos = nodePositions[node.id] ?? { x: 20, y: 20 };
                    const state = activeRun?.nodeStates[node.id] ?? 'IDLE';
                    const badgeColor =
                      state === 'COMPLETED'
                        ? '#22c55e'
                        : state === 'WAITING_APPROVAL'
                          ? '#f59e0b'
                          : state === 'FAILED' || state === 'REJECTED'
                            ? '#ef4444'
                            : '#64748b';
                    return (
                      <g key={node.id} transform={`translate(${pos.x}, ${pos.y})`}>
                        <rect
                          width={116}
                          height={36}
                          rx={8}
                          fill="var(--mo-bg-surface)"
                          stroke={badgeColor}
                          strokeWidth={1.75}
                        />
                        <text x={8} y={15} fill="var(--mo-fg-primary)" fontSize="10" fontWeight="600">
                          {(node.label ?? node.id).slice(0, 16)}
                        </text>
                        <text x={8} y={29} fill={badgeColor} fontSize="8.5">
                          {(node.nodeType ?? 'AGENT')} • {state}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {activeRun && activeRun.run.status === 'WAITING_APPROVAL' && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs"
                  style={{
                    borderColor: 'rgba(245, 158, 11, 0.45)',
                    backgroundColor: 'rgba(245, 158, 11, 0.12)',
                  }}
                >
                  <div className="flex items-center gap-2 text-amber-600">
                    <ShieldAlert className="h-4 w-4" />
                    <span>Human approval required to resume DAG run {activeRun.run.id.slice(0, 8)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {Object.entries(activeRun.nodeStates)
                      .filter(([, st]) => st === 'WAITING_APPROVAL')
                      .map(([nodeId]) => (
                        <div key={nodeId} className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px]">{nodeId}:</span>
                          <button
                            type="button"
                            onClick={() => void handleApproveNode(nodeId, true)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white"
                          >
                            <Check className="h-3 w-3" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApproveNode(nodeId, false)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white"
                          >
                            <X className="h-3 w-3" />
                            Reject
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  Execution History ({runs.length})
                </div>
                {runs.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => void handleOpenRun(r.id)}
                    className="flex w-full cursor-pointer items-center justify-between rounded-lg border px-3 py-1.5 text-left text-xs"
                    style={{
                      borderColor: activeRun?.run.id === r.id ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-canvas)',
                    }}
                  >
                    <span className="font-mono">{r.id.slice(0, 12)}</span>
                    <span>{r.status}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div
              className="rounded-xl border p-6 text-center text-xs"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
            >
              No workflow DAGs yet. Create your first DAG on the right.
            </div>
          )}

          {dags.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {dags.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setSelectedDagId(d.id);
                    setActiveRun(null);
                  }}
                  className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs"
                  style={{
                    borderColor: selectedDag?.id === d.id ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                  }}
                >
                  {d.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <form
          onSubmit={handleCreateDag}
          className="space-y-3 rounded-xl border p-4"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            New Workflow DAG
          </h3>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Workflow Name"
            className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          />
          <textarea
            required
            rows={11}
            value={definitionJson}
            onChange={(e) => setDefinitionJson(e.target.value)}
            className="w-full rounded-lg border px-3 py-2 font-mono text-[11px] outline-none"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
          />
          <button
            type="submit"
            className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            Validate & Save DAG
          </button>
        </form>
      </div>
    </div>
  );
}
