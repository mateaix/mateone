import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, GitFork, Play, Plus, RefreshCw, ShieldAlert, Trash2, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiTextarea,
} from '../../components/ui';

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
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const [dags, setDags] = useState<WorkflowDag[]>([]);
  const [selectedDagId, setSelectedDagId] = useState<string | null>(null);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [activeRun, setActiveRun] = useState<WorkflowRunView | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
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

  async function handleCreateDag() {
    if (!name.trim()) return;
    setError(null);
    try {
      const created = await apiRequest<WorkflowDag>('/api/v1/workflows', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
          definitionJson,
        }),
      });
      setName('');
      setDescription('');
      setCreateOpen(false);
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
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<GitFork className="h-5 w-5 shrink-0" />}
        title={isZh ? '工作流 DAG' : 'Workflow DAG'}
        subtitle={
          isZh
            ? '多节点拓扑编排、并行波次调度与人工审批检查点。'
            : 'Topological fan-out/merge execution waves with human-in-the-loop approval gates.'
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadDags()}
              disabled={loading}
              className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              aria-label={t('common.refresh')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                setName('');
                setDescription('');
                setDefinitionJson(DEFAULT_DAG_PRESET);
                setCreateOpen(true);
              }}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{isZh ? '新建工作流' : 'New Workflow'}</span>
            </button>
          </>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-500">
          {error}
        </div>
      )}

      {dags.length === 0 && !loading ? (
        <UiEmptyState
          icon={<GitFork className="h-6 w-6" />}
          title={isZh ? '还没有定义 DAG 工作流' : 'No Workflow DAGs yet'}
          description={
            isZh
              ? '编排分支扇出 (Fan-Out)、并行 Agent 执行与人工确认节点。点击下方模板一键创建：'
              : 'Design topological workflows with parallel waves and approval gates.'
          }
          action={
            <button
              type="button"
              onClick={() => {
                setName(isZh ? '全栈发版流水线' : 'Release Validation Pipeline');
                setCreateOpen(true);
              }}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '新建工作流' : 'New Workflow'}</span>
            </button>
          }
        />
      ) : (
        <div
          className="grid min-h-[500px] overflow-hidden rounded-2xl border lg:grid-cols-[260px_1fr]"
          style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
        >
          <aside
            className="space-y-1.5 border-b p-3 lg:border-b-0 lg:border-r"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? `工作流 (${dags.length})` : `Workflows (${dags.length})`}
            </div>
            {dags.map((d) => {
              const active = selectedDag?.id === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setSelectedDagId(d.id);
                    setActiveRun(null);
                  }}
                  className={`w-full cursor-pointer rounded-xl border p-3 text-left ${
                    active ? 'shadow-2xs' : 'mo-hover border-transparent'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
                    borderColor: active ? 'var(--mo-border-default)' : 'transparent',
                  }}
                >
                  <div className="truncate text-xs font-semibold">{d.name}</div>
                  {d.description && (
                    <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {d.description}
                    </div>
                  )}
                </button>
              );
            })}
          </aside>

          <section className="p-6 space-y-4">
            {selectedDag && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold">{selectedDag.name}</h2>
                    <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      {selectedDag.description ?? 'No description'} • {parsedGraph.nodes.length} nodes · {parsedGraph.edges.length} edges
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleStartRun(selectedDag.id)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {isZh ? '执行流水线' : 'Execute Run'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteDag(selectedDag.id)}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border text-red-500 hover:bg-red-500/10"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                      title="Delete DAG"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div
                  className="overflow-x-auto rounded-xl border p-3"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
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
                            fill="var(--mo-composer-bg)"
                            stroke={badgeColor}
                            strokeWidth={1.75}
                          />
                          <text x={8} y={15} fill="var(--mo-fg-primary)" fontSize="10" fontWeight="600">
                            {(node.label ?? node.id).slice(0, 16)}
                          </text>
                          <text x={8} y={29} fill={badgeColor} fontSize="8.5">
                            {node.nodeType ?? 'AGENT'} • {state}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {activeRun && activeRun.run.status === 'WAITING_APPROVAL' && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
                    style={{ borderColor: 'rgba(245, 158, 11, 0.45)', backgroundColor: 'rgba(245, 158, 11, 0.12)' }}
                  >
                    <div className="flex items-center gap-2 text-amber-500">
                      <ShieldAlert className="h-4 w-4" />
                      <span>Human approval required ({activeRun.run.id.slice(0, 8)})</span>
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
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white"
                            >
                              <Check className="h-3 w-3" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleApproveNode(nodeId, false)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white"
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
                  <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh ? `运行历史 (${runs.length})` : `Execution History (${runs.length})`}
                  </div>
                  {runs.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => void handleOpenRun(r.id)}
                      className="mo-hover flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-left text-xs"
                      style={{
                        borderColor: activeRun?.run.id === r.id ? 'var(--mo-border-focus)' : 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-surface)',
                      }}
                    >
                      <span className="font-mono">{r.id.slice(0, 12)}</span>
                      <span>{r.status}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* Create DAG Modal */}
      <UiModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={isZh ? '新建工作流 DAG' : 'New Workflow DAG'}
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!name.trim()}
              onClick={() => void handleCreateDag()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '验证并保存' : 'Validate & Save DAG'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>{isZh ? '工作流名称' : 'Workflow Name'}</span>
              <UiInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Release Gate" />
            </label>
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>{isZh ? '简介（可选）' : 'Description (optional)'}</span>
              <UiInput value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description..." />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>DAG JSON</span>
            <UiTextarea
              rows={10}
              value={definitionJson}
              onChange={(e) => setDefinitionJson(e.target.value)}
              className="font-mono text-[11px]"
            />
          </label>
        </div>
      </UiModal>
    </div>
  );
}
