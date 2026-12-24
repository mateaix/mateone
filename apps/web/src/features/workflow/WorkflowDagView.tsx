import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  GitFork,
  Layers,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import {
  UiButton,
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

interface DagPresetTemplate {
  id: 'release' | 'codeAudit' | 'research';
  definitionJson: string;
}

const DAG_PRESETS: DagPresetTemplate[] = [
  {
    id: 'release',
    definitionJson: JSON.stringify(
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
    ),
  },
  {
    id: 'codeAudit',
    definitionJson: JSON.stringify(
      {
        nodes: [
          { id: 'split', label: 'Collect Diff', nodeType: 'FAN_OUT' },
          { id: 'lint', label: 'Static Lint', nodeType: 'TOOL' },
          { id: 'sec', label: 'Security Audit', nodeType: 'AGENT' },
          { id: 'test', label: 'Regression Suite', nodeType: 'TOOL' },
          { id: 'signoff', label: 'Lead Signoff', nodeType: 'APPROVAL' },
          { id: 'report', label: 'Publish Summary', nodeType: 'MERGE' },
        ],
        edges: [
          { from: 'split', to: 'lint' },
          { from: 'split', to: 'sec' },
          { from: 'split', to: 'test' },
          { from: 'lint', to: 'signoff' },
          { from: 'sec', to: 'signoff' },
          { from: 'test', to: 'signoff' },
          { from: 'signoff', to: 'report' },
        ],
      },
      null,
      2,
    ),
  },
  {
    id: 'research',
    definitionJson: JSON.stringify(
      {
        nodes: [
          { id: 'scope', label: 'Frame Question', nodeType: 'AGENT' },
          { id: 'docs', label: 'Read Specs', nodeType: 'TOOL' },
          { id: 'bench', label: 'Benchmark Diff', nodeType: 'AGENT' },
          { id: 'brief', label: 'Compile Brief', nodeType: 'MERGE' },
        ],
        edges: [
          { from: 'scope', to: 'docs' },
          { from: 'scope', to: 'bench' },
          { from: 'docs', to: 'brief' },
          { from: 'bench', to: 'brief' },
        ],
      },
      null,
      2,
    ),
  },
];

const NODE_W = 196;
const NODE_H = 62;
const COL_GAP = 64;
const ROW_GAP = 22;
const PAD_X = 28;
const PAD_Y = 26;

function truncateLabel(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1))}…`;
}

function parseDefinitionSafe(jsonText: string): {
  nodes: ParsedNode[];
  edges: ParsedEdge[];
  waves: string[][];
  valid: boolean;
  validationError: string | null;
} {
  try {
    const parsed = JSON.parse(jsonText) as { nodes?: unknown; edges?: unknown };
    const nodes: ParsedNode[] = Array.isArray(parsed.nodes)
      ? parsed.nodes
          .map((n): ParsedNode | null => {
            const rec = n as { id?: unknown; label?: unknown; nodeType?: unknown };
            const id = String(rec?.id ?? '').trim();
            if (!id) return null;
            return {
              id,
              label: typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : id,
              nodeType:
                typeof rec.nodeType === 'string' && rec.nodeType.trim()
                  ? rec.nodeType.trim().toUpperCase()
                  : 'AGENT',
            };
          })
          .filter((x): x is ParsedNode => x !== null)
      : [];

    if (nodes.length === 0) {
      return {
        nodes: [],
        edges: [],
        waves: [],
        valid: false,
        validationError: 'Nodes array is empty',
      };
    }

    const idSet = new Set(nodes.map((n) => n.id));
    const edges: ParsedEdge[] = Array.isArray(parsed.edges)
      ? parsed.edges
          .map((e) => {
            const rec = e as { from?: unknown; to?: unknown };
            return {
              from: String(rec?.from ?? '').trim(),
              to: String(rec?.to ?? '').trim(),
            };
          })
          .filter((e) => e.from && e.to)
      : [];

    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();
    for (const n of nodes) {
      inDegree.set(n.id, 0);
      adj.set(n.id, []);
    }

    for (const edge of edges) {
      if (!idSet.has(edge.from) || !idSet.has(edge.to)) {
        return {
          nodes,
          edges,
          waves: [],
          valid: false,
          validationError: `Unknown node in edge ${edge.from} -> ${edge.to}`,
        };
      }
      if (edge.from === edge.to) {
        return {
          nodes,
          edges,
          waves: [],
          valid: false,
          validationError: `Self-loop on ${edge.from}`,
        };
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
      const seen = new Set(waves.flat());
      const leftovers = nodes.map((n) => n.id).filter((id) => !seen.has(id));
      if (leftovers.length > 0) waves.push(leftovers);
      return {
        nodes,
        edges,
        waves,
        valid: false,
        validationError: 'Cycle detected in DAG',
      };
    }

    return { nodes, edges, waves, valid: true, validationError: null };
  } catch {
    return {
      nodes: [],
      edges: [],
      waves: [],
      valid: false,
      validationError: 'Invalid JSON syntax',
    };
  }
}

export function WorkflowDagView() {
  const { t } = useI18n();

  const [dags, setDags] = useState<WorkflowDag[]>([]);
  const [selectedDagId, setSelectedDagId] = useState<string | null>(null);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [activeRun, setActiveRun] = useState<WorkflowRunView | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [definitionJson, setDefinitionJson] = useState(DAG_PRESETS[0].definitionJson);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);

  const selectedDag = useMemo(
    () => dags.find((d) => d.id === selectedDagId) ?? dags[0] ?? null,
    [dags, selectedDagId],
  );

  const formatNodeStatus = useCallback(
    (state: string) => {
      switch (state) {
        case 'COMPLETED':
          return t('workflow.node.completed');
        case 'WAITING_APPROVAL':
          return t('workflow.node.waitingApproval');
        case 'PENDING':
          return t('workflow.node.pending');
        case 'REJECTED':
          return t('workflow.node.rejected');
        case 'FAILED':
          return t('workflow.node.failed');
        default:
          return t('workflow.node.idle');
      }
    },
    [t],
  );

  const formatRunStatus = useCallback(
    (status: string) => {
      switch (status) {
        case 'COMPLETED':
          return t('workflow.run.completed');
        case 'WAITING_APPROVAL':
          return t('workflow.run.waitingApproval');
        case 'REJECTED':
          return t('workflow.run.rejected');
        case 'FAILED':
          return t('workflow.run.failed');
        default:
          return status;
      }
    },
    [t],
  );

  const loadDags = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiRequest<WorkflowDag[]>('/api/v1/workflows');
      const safe = Array.isArray(list) ? list : [];
      setDags(safe);
      if (safe.length > 0 && !selectedDagId) {
        setSelectedDagId(safe[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t('workflow.errLoad'));
    } finally {
      setLoading(false);
    }
  }, [selectedDagId, t]);

  useEffect(() => {
    void loadDags();
  }, [loadDags]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedDag) {
      setRuns([]);
      setActiveRun(null);
      return;
    }
    apiRequest<WorkflowRun[]>(`/api/v1/workflows/${encodeURIComponent(selectedDag.id)}/runs`)
      .then(async (list) => {
        if (cancelled) return;
        const safeRuns = Array.isArray(list) ? list : [];
        setRuns(safeRuns);
        if (safeRuns.length > 0) {
          const latest = await apiRequest<WorkflowRunView>(
            `/api/v1/workflows/runs/${encodeURIComponent(safeRuns[0].id)}`,
          ).catch(() => null);
          if (!cancelled && latest) {
            setActiveRun(latest);
          }
        } else {
          setActiveRun(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRuns([]);
          setActiveRun(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDag]);

  async function handleCreateDag() {
    if (!name.trim() || !modalPreview.valid) return;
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
      setSelectedNodeId(null);
      await loadDags();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('workflow.errCreate'));
    }
  }

  async function handleDeleteDag(id: string) {
    setError(null);
    try {
      await apiRequest<void>(`/api/v1/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (selectedDagId === id) {
        setSelectedDagId(null);
        setActiveRun(null);
        setSelectedNodeId(null);
      }
      await loadDags();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('workflow.errDelete'));
    }
  }

  async function handleStartRun(dagId: string) {
    setError(null);
    setExecuting(true);
    try {
      const view = await apiRequest<WorkflowRunView>(
        `/api/v1/workflows/${encodeURIComponent(dagId)}/runs`,
        { method: 'POST' },
      );
      setActiveRun(view);
      const waitingEntry = Object.entries(view.nodeStates).find(
        ([, st]) => st === 'WAITING_APPROVAL',
      );
      if (waitingEntry) {
        setSelectedNodeId(waitingEntry[0]);
      }
      const list = await apiRequest<WorkflowRun[]>(
        `/api/v1/workflows/${encodeURIComponent(dagId)}/runs`,
      );
      setRuns(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('workflow.errExecute'));
    } finally {
      setExecuting(false);
    }
  }

  async function handleOpenRun(runId: string) {
    setError(null);
    try {
      const view = await apiRequest<WorkflowRunView>(
        `/api/v1/workflows/runs/${encodeURIComponent(runId)}`,
      );
      setActiveRun(view);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('workflow.errLoadRun'));
    }
  }

  async function handleApproveNode(nodeId: string, approved: boolean) {
    if (!activeRun) return;
    setError(null);
    try {
      const updated = await apiRequest<WorkflowRunView>(
        `/api/v1/workflows/runs/${encodeURIComponent(activeRun.run.id)}/nodes/${encodeURIComponent(nodeId)}/approve`,
        {
          method: 'POST',
          body: JSON.stringify({ approved }),
        },
      );
      setActiveRun(updated);
      if (selectedDag) {
        const list = await apiRequest<WorkflowRun[]>(
          `/api/v1/workflows/${encodeURIComponent(selectedDag.id)}/runs`,
        );
        setRuns(Array.isArray(list) ? list : []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t('workflow.errApprove'));
    }
  }

  const parsedGraph = useMemo(
    () =>
      selectedDag
        ? parseDefinitionSafe(selectedDag.definitionJson)
        : { nodes: [], edges: [], waves: [], valid: false, validationError: null },
    [selectedDag],
  );

  const modalPreview = useMemo(() => parseDefinitionSafe(definitionJson), [definitionJson]);

  const effectiveWaves = useMemo(() => {
    if (activeRun?.waves && activeRun.waves.length > 0) {
      return activeRun.waves;
    }
    return parsedGraph.waves;
  }, [activeRun, parsedGraph.waves]);

  const { nodePositions, canvasW, canvasH } = useMemo(() => {
    const positions: Record<string, { x: number; y: number }> = {};
    const waves = effectiveWaves;
    const maxRows = Math.max(1, ...waves.map((w) => w.length));
    const maxColHeight = maxRows * NODE_H + (maxRows - 1) * ROW_GAP;
    const width = Math.max(
      640,
      PAD_X * 2 + waves.length * NODE_W + Math.max(0, waves.length - 1) * COL_GAP,
    );
    const height = Math.max(200, PAD_Y * 2 + maxColHeight);

    waves.forEach((wave, col) => {
      const colHeight = wave.length * NODE_H + Math.max(0, wave.length - 1) * ROW_GAP;
      const startY = PAD_Y + (maxColHeight - colHeight) / 2;
      const x = PAD_X + col * (NODE_W + COL_GAP);
      wave.forEach((nodeId, row) => {
        positions[nodeId] = {
          x,
          y: startY + row * (NODE_H + ROW_GAP),
        };
      });
    });

    return { nodePositions: positions, canvasW: width, canvasH: height };
  }, [effectiveWaves]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, ParsedNode>();
    for (const n of parsedGraph.nodes) map.set(n.id, n);
    return map;
  }, [parsedGraph.nodes]);

  const inspectedNode = useMemo(() => {
    if (parsedGraph.nodes.length === 0) return null;
    if (selectedNodeId && nodeMap.has(selectedNodeId)) {
      return nodeMap.get(selectedNodeId) ?? null;
    }
    if (activeRun) {
      const waitingId = Object.entries(activeRun.nodeStates).find(
        ([, st]) => st === 'WAITING_APPROVAL',
      )?.[0];
      if (waitingId && nodeMap.has(waitingId)) {
        return nodeMap.get(waitingId) ?? null;
      }
    }
    return parsedGraph.nodes[0] ?? null;
  }, [activeRun, nodeMap, parsedGraph.nodes, selectedNodeId]);

  const applyPreset = (preset: DagPresetTemplate) => {
    setName(t(`workflow.preset.${preset.id}.name`));
    setDescription(t(`workflow.preset.${preset.id}.desc`));
    setDefinitionJson(preset.definitionJson);
  };

  const statusTone = (state: string) => {
    switch (state) {
      case 'COMPLETED':
        return {
          stroke: '#16a34a',
          text: '#22c55e',
          dot: '#22c55e',
          edge: 'rgba(34, 197, 94, 0.48)',
        };
      case 'WAITING_APPROVAL':
        return {
          stroke: '#d97706',
          text: '#f59e0b',
          dot: '#f59e0b',
          edge: 'rgba(245, 158, 11, 0.55)',
        };
      case 'REJECTED':
      case 'FAILED':
        return {
          stroke: '#dc2626',
          text: '#ef4444',
          dot: '#ef4444',
          edge: 'rgba(239, 68, 68, 0.48)',
        };
      default:
        return {
          stroke: 'var(--mo-composer-border-focus)',
          text: 'var(--mo-fg-muted)',
          dot: 'var(--mo-fg-muted)',
          edge: 'var(--mo-composer-border-focus)',
        };
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<GitFork className="h-5 w-5 shrink-0" />}
        title={t('workflow.title')}
        subtitle={t('workflow.subtitle')}
        actions={
          <>
            <UiButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void loadDags()}
              disabled={loading}
              aria-label={t('common.refresh')}
              className="!h-9 !w-9 !px-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </UiButton>
            <UiButton
              type="button"
              variant="primary"
              size="md"
              onClick={() => {
                setName('');
                setDescription('');
                setDefinitionJson(DAG_PRESETS[0].definitionJson);
                setCreateOpen(true);
              }}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{t('workflow.newWorkflow')}</span>
            </UiButton>
          </>
        }
      />

      {error && (
        <div
          className="rounded-xl border px-4 py-2.5 text-xs"
          style={{
            borderColor: 'var(--mo-composer-border-focus)',
            backgroundColor: 'var(--mo-bg-surface)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          {error}
        </div>
      )}

      {dags.length === 0 && !loading ? (
        <UiEmptyState
          icon={<GitFork className="h-6 w-6" />}
          title={t('workflow.emptyTitle')}
          description={t('workflow.emptyDesc')}
          action={
            <UiButton
              type="button"
              variant="primary"
              size="md"
              onClick={() => {
                applyPreset(DAG_PRESETS[0]);
                setCreateOpen(true);
              }}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" />
              <span>{t('workflow.newWorkflow')}</span>
            </UiButton>
          }
        />
      ) : (
        <div
          className="grid min-h-[520px] overflow-hidden rounded-2xl border lg:grid-cols-[224px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)]"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          {/* Left DAG List */}
          <aside
            className="space-y-1.5 border-b p-3 lg:border-b-0 lg:border-r"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div
              className="flex items-center justify-between px-1 pb-1 text-[11px] font-medium uppercase tracking-wider"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <span>{t('workflow.workflowsHeader')}</span>
              <span>{dags.length}</span>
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
                    setSelectedNodeId(null);
                  }}
                  className={`w-full cursor-pointer rounded-xl border p-3 text-left transition-colors ${
                    active ? 'shadow-2xs' : 'mo-hover border-transparent'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
                    borderColor: active ? 'var(--mo-border-focus)' : 'transparent',
                  }}
                >
                  <div
                    className="truncate text-xs font-semibold"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  >
                    {d.name}
                  </div>
                  <div
                    className="mt-0.5 truncate text-[11px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {d.description || t('workflow.defaultDescShort')}
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Right DAG Canvas & Inspector */}
          <section className="min-w-0 space-y-4 p-5 sm:p-6">
            {selectedDag && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2
                      className="truncate text-base font-semibold"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      {selectedDag.name}
                    </h2>
                    <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      {selectedDag.description || t('workflow.defaultDescLong')}{' '}
                      ·{' '}
                      {t('workflow.graphStats', {
                        nodes: parsedGraph.nodes.length,
                        edges: parsedGraph.edges.length,
                        waves: effectiveWaves.length,
                      })}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <UiButton
                      type="button"
                      variant="primary"
                      size="md"
                      onClick={() => void handleStartRun(selectedDag.id)}
                      disabled={executing}
                      className="gap-1.5"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>
                        {executing ? t('workflow.running') : t('workflow.executeRun')}
                      </span>
                    </UiButton>
                    <UiButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleDeleteDag(selectedDag.id)}
                      aria-label={t('workflow.deleteDag')}
                      className="!h-9 !w-9 !px-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </UiButton>
                  </div>
                </div>

                {/* SVG DAG Canvas */}
                <div
                  data-testid="workflow-dag-canvas"
                  className="overflow-x-auto rounded-xl border p-3"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                  }}
                >
                  <svg
                    viewBox={`0 0 ${canvasW} ${canvasH}`}
                    className="w-full select-none"
                    style={{ minWidth: Math.min(canvasW, 680), height: 'auto', maxHeight: 360 }}
                  >
                    <defs>
                      <marker
                        id="dag-arrow-idle"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 1 2 L 8 5 L 1 8 z" fill="var(--mo-composer-border-focus)" />
                      </marker>
                      <marker
                        id="dag-arrow-active"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 1 2 L 8 5 L 1 8 z" fill="#22c55e" />
                      </marker>
                    </defs>

                    {/* Edges: right-center -> left-center cubic Bezier */}
                    {parsedGraph.edges.map((edge, idx) => {
                      const from = nodePositions[edge.from];
                      const to = nodePositions[edge.to];
                      if (!from || !to) return null;
                      const x1 = from.x + NODE_W;
                      const y1 = from.y + NODE_H / 2;
                      const x2 = to.x - 4;
                      const y2 = to.y + NODE_H / 2;
                      const dx = Math.max(24, (x2 - x1) * 0.5);
                      const fromState = activeRun?.nodeStates[edge.from] ?? 'IDLE';
                      const isDone = fromState === 'COMPLETED';
                      const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                      return (
                        <path
                          key={`${edge.from}-${edge.to}-${idx}`}
                          d={d}
                          fill="none"
                          stroke={isDone ? 'rgba(34, 197, 94, 0.55)' : 'var(--mo-composer-border-focus)'}
                          strokeOpacity={isDone ? 1 : 0.7}
                          strokeWidth={isDone ? 2 : 1.75}
                          markerEnd={isDone ? 'url(#dag-arrow-active)' : 'url(#dag-arrow-idle)'}
                        />
                      );
                    })}

                    {/* Nodes with clipPath + strictly bounded two-row layout */}
                    {parsedGraph.nodes.map((node) => {
                      const pos = nodePositions[node.id] ?? { x: PAD_X, y: PAD_Y };
                      const state = activeRun?.nodeStates[node.id] ?? 'IDLE';
                      const tone = statusTone(state);
                      const isSelectedNode = inspectedNode?.id === node.id;
                      const clipId = `dag-node-clip-${node.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
                      const titleText = truncateLabel(node.label ?? node.id, 18);
                      const typeText = truncateLabel((node.nodeType ?? 'AGENT').toUpperCase(), 11);
                      const stateText = formatNodeStatus(state);

                      return (
                        <g
                          key={node.id}
                          data-testid={`dag-node-${node.id}`}
                          transform={`translate(${pos.x}, ${pos.y})`}
                          onClick={() => setSelectedNodeId(node.id)}
                          style={{ cursor: 'pointer' }}
                        >
                          <defs>
                            <clipPath id={clipId}>
                              <rect x={0} y={0} width={NODE_W} height={NODE_H} rx={10} />
                            </clipPath>
                          </defs>

                          {isSelectedNode && (
                            <rect
                              x={-3}
                              y={-3}
                              width={NODE_W + 6}
                              height={NODE_H + 6}
                              rx={13}
                              fill="none"
                              stroke="var(--mo-fg-muted)"
                              strokeOpacity={0.38}
                              strokeWidth={1.5}
                            />
                          )}

                          <rect
                            width={NODE_W}
                            height={NODE_H}
                            rx={10}
                            fill="var(--mo-composer-bg)"
                            stroke={tone.stroke}
                            strokeWidth={isSelectedNode ? 2 : 1.5}
                          />

                          <g clipPath={`url(#${clipId})`}>
                            <circle cx={15} cy={22} r={3.5} fill={tone.dot} />
                            <text
                              x={25}
                              y={26}
                              fill="var(--mo-fg-primary)"
                              fontSize="12"
                              fontWeight="600"
                              fontFamily="system-ui, -apple-system, sans-serif"
                            >
                              {titleText}
                            </text>
                            <text
                              x={14}
                              y={46}
                              fill="var(--mo-fg-muted)"
                              fontSize="9.5"
                              fontWeight="500"
                              fontFamily="ui-monospace, SFMono-Regular, monospace"
                            >
                              {typeText}
                            </text>
                            <text
                              x={NODE_W - 14}
                              y={46}
                              textAnchor="end"
                              fill={tone.text}
                              fontSize="9.5"
                              fontWeight="600"
                              fontFamily="system-ui, -apple-system, sans-serif"
                            >
                              {stateText}
                            </text>
                          </g>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Approval Gate Banner */}
                {activeRun && activeRun.run.status === 'WAITING_APPROVAL' && (
                  <div
                    data-testid="workflow-approval-banner"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
                    style={{
                      borderColor: 'rgba(217, 119, 6, 0.35)',
                      backgroundColor: 'rgba(217, 119, 6, 0.08)',
                    }}
                  >
                    <div className="flex items-center gap-2" style={{ color: '#f59e0b' }}>
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                      <span className="font-medium">
                        {t('workflow.approvalRequired')}
                      </span>
                      <span
                        className="rounded-md px-1.5 py-0.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: 'var(--mo-bg-surface)',
                          color: 'var(--mo-fg-muted)',
                        }}
                      >
                        {activeRun.run.id.slice(0, 12)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {Object.entries(activeRun.nodeStates)
                        .filter(([, st]) => st === 'WAITING_APPROVAL')
                        .map(([nodeId]) => {
                          const nodeLabel = nodeMap.get(nodeId)?.label ?? nodeId;
                          return (
                            <div key={nodeId} className="flex items-center gap-2">
                              <span
                                className="text-[11px] font-medium"
                                style={{ color: 'var(--mo-fg-secondary)' }}
                              >
                                {nodeLabel}:
                              </span>
                              <UiButton
                                type="button"
                                variant="primary"
                                size="sm"
                                onClick={() => void handleApproveNode(nodeId, true)}
                                className="gap-1"
                              >
                                <Check className="h-3 w-3" />
                                <span>{t('workflow.approve')}</span>
                              </UiButton>
                              <UiButton
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => void handleApproveNode(nodeId, false)}
                                className="gap-1"
                              >
                                <X className="h-3 w-3" />
                                <span>{t('workflow.reject')}</span>
                              </UiButton>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}

                {/* Interactive Selected Node Inspector */}
                {inspectedNode && (
                  <div
                    data-testid="workflow-node-inspector"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Layers className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
                      <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {inspectedNode.label ?? inspectedNode.id}
                      </span>
                      <span
                        className="rounded-md px-1.5 py-0.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: 'var(--mo-composer-bg)',
                          color: 'var(--mo-fg-muted)',
                        }}
                      >
                        {inspectedNode.id} · {(inspectedNode.nodeType ?? 'AGENT').toUpperCase()}
                      </span>
                      <span
                        className="rounded-full border px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          color: statusTone(activeRun?.nodeStates[inspectedNode.id] ?? 'IDLE').text,
                        }}
                      >
                        {formatNodeStatus(activeRun?.nodeStates[inspectedNode.id] ?? 'IDLE')}
                      </span>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-2 text-[11px]"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      <span>
                        {t('workflow.upstream')}{' '}
                        {parsedGraph.edges
                          .filter((e) => e.to === inspectedNode.id)
                          .map((e) => nodeMap.get(e.from)?.label ?? e.from)
                          .join(', ') || t('workflow.none')}
                      </span>
                      <ArrowRight className="h-3 w-3 opacity-50" />
                      <span>
                        {t('workflow.downstream')}{' '}
                        {parsedGraph.edges
                          .filter((e) => e.from === inspectedNode.id)
                          .map((e) => nodeMap.get(e.to)?.label ?? e.to)
                          .join(', ') || t('workflow.none')}
                      </span>
                    </div>
                  </div>
                )}

                {/* Execution History */}
                <div className="space-y-1.5">
                  <div
                    className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    <span>{t('workflow.execHistory')}</span>
                    <span>{runs.length}</span>
                  </div>
                  {runs.length === 0 ? (
                    <div
                      className="rounded-xl border border-dashed px-3 py-4 text-center text-xs"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-muted)',
                      }}
                    >
                      {t('workflow.noRuns')}
                    </div>
                  ) : (
                    runs.map((r) => {
                      const isSelRun = activeRun?.run.id === r.id;
                      const rTone = statusTone(r.status);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => void handleOpenRun(r.id)}
                          className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors"
                          style={{
                            borderColor: isSelRun
                              ? 'var(--mo-border-focus)'
                              : 'var(--mo-border-default)',
                            backgroundColor: isSelRun
                              ? 'var(--mo-bg-surface)'
                              : 'transparent',
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: rTone.dot }}
                            />
                            <span
                              className="truncate font-mono"
                              style={{ color: 'var(--mo-fg-primary)' }}
                            >
                              {r.id.slice(0, 14)}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-3">
                            <span
                              className="flex items-center gap-1 text-[11px]"
                              style={{ color: 'var(--mo-fg-muted)' }}
                            >
                              <Clock className="h-3 w-3" />
                              {new Date(r.createdAt).toLocaleTimeString()}
                            </span>
                            <span
                              className="rounded-full border px-2 py-0.5 text-[10px] font-medium"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: rTone.text,
                              }}
                            >
                              {formatRunStatus(r.status)}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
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
        title={t('workflow.modalTitle')}
        subtitle={t('workflow.modalSubtitle')}
        size="lg"
        footer={
          <>
            <UiButton
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setCreateOpen(false)}
            >
              {t('workflow.cancel')}
            </UiButton>
            <UiButton
              type="button"
              variant="primary"
              size="md"
              disabled={!name.trim() || !modalPreview.valid}
              onClick={() => void handleCreateDag()}
              className="gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('workflow.validateSave')}</span>
            </UiButton>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="space-y-1.5">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('workflow.quickTemplates')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {DAG_PRESETS.map((preset) => (
                <UiButton
                  key={preset.id}
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => applyPreset(preset)}
                >
                  {t(`workflow.preset.${preset.id}.name`)}
                </UiButton>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('workflow.nameLabel')}
              </span>
              <UiInput
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('workflow.namePlaceholder')}
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('workflow.descLabel')}
              </span>
              <UiInput
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('workflow.descPlaceholder')}
              />
            </label>
          </div>

          <label className="block space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                DAG JSON
              </span>
              <span
                className="font-mono text-[11px]"
                style={{ color: modalPreview.valid ? '#22c55e' : '#ef4444' }}
              >
                {modalPreview.valid
                  ? t('workflow.validSummary', {
                      nodes: modalPreview.nodes.length,
                      edges: modalPreview.edges.length,
                      waves: modalPreview.waves.length,
                    })
                  : modalPreview.validationError}
              </span>
            </div>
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
