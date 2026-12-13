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
  id: string;
  nameEn: string;
  nameZh: string;
  nameKo: string;
  descEn: string;
  descZh: string;
  descKo: string;
  definitionJson: string;
}

const DAG_PRESETS: DagPresetTemplate[] = [
  {
    id: 'release',
    nameEn: 'Release Review',
    nameZh: '发版多端审计流水线',
    nameKo: '릴리스 검증 파이프라인',
    descEn: 'Parallel Rust & Java audits converging into a human approval gate.',
    descZh: '并行执行 Rust 与 Java 审查波次，经人工审批节点后合并发版。',
    descKo: 'Rust 및 Java 병렬 감사 후 수동 승인을 거쳐 병합합니다.',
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
    id: 'code-audit',
    nameEn: 'Parallel Code Audit',
    nameZh: '全仓并行代码与安全扫描',
    nameKo: '병렬 코드·보안 감사',
    descEn: 'Fan-out static checks, security scan, and final synthesis.',
    descZh: '扇出静态规范、依赖安全与测试验证分支，最后汇总生成报告。',
    descKo: '정적 검사·보안 스캔·테스트를 병렬 실행하고 요약합니다.',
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
    nameEn: 'Research & Brief',
    nameZh: '多源资料对比与研报流',
    nameKo: '리서치 요약 파이프라인',
    descEn: 'Retrieve primary docs, synthesize findings, and publish brief.',
    descZh: '并行抓取资料与代码依据，经过对比归纳生成结构化结论。',
    descKo: '자료 수집과 코드 근거를 병렬 분석해 최종 브리프를 작성합니다.',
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
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const isKo = locale.startsWith('ko');
  const tr = useCallback(
    (en: string, zh: string, ko?: string) => (isZh ? zh : isKo ? ko ?? en : en),
    [isZh, isKo],
  );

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
          return tr('Done', '已完成', '완료');
        case 'WAITING_APPROVAL':
          return tr('Approval', '待审批', '승인 대기');
        case 'PENDING':
          return tr('Pending', '待执行', '대기');
        case 'REJECTED':
          return tr('Rejected', '已驳回', '반려됨');
        case 'FAILED':
          return tr('Failed', '失败', '실패');
        default:
          return tr('Idle', '就绪', '준비');
      }
    },
    [tr],
  );

  const formatRunStatus = useCallback(
    (status: string) => {
      switch (status) {
        case 'COMPLETED':
          return tr('Completed', '已完成', '완료');
        case 'WAITING_APPROVAL':
          return tr('Waiting Approval', '等待人工审批', '승인 대기');
        case 'REJECTED':
          return tr('Rejected', '已驳回', '반려됨');
        case 'FAILED':
          return tr('Failed', '失败', '실패');
        default:
          return status;
      }
    },
    [tr],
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
      setError(
        e instanceof Error
          ? e.message
          : tr('Failed to load workflows', '加载工作流失败', '워크플로를 불러오지 못했습니다'),
      );
    } finally {
      setLoading(false);
    }
  }, [selectedDagId, tr]);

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
      setError(
        e instanceof Error
          ? e.message
          : tr('Failed to create workflow DAG', '创建工作流失败', '워크플로 생성 실패'),
      );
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
      setError(
        e instanceof Error
          ? e.message
          : tr('Failed to delete workflow', '删除工作流失败', '워크플로 삭제 실패'),
      );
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
      setError(
        e instanceof Error
          ? e.message
          : tr('Failed to execute DAG', '执行工作流失败', '워크플로 실행 실패'),
      );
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
      setError(e instanceof Error ? e.message : tr('Failed to load run', '加载运行详情失败', '실행 조회 실패'));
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
      setError(
        e instanceof Error
          ? e.message
          : tr('Approval update failed', '审批操作失败', '승인 처리 실패'),
      );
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
    setName(isZh ? preset.nameZh : isKo ? preset.nameKo : preset.nameEn);
    setDescription(isZh ? preset.descZh : isKo ? preset.descKo : preset.descEn);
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
        title={tr('Workflow DAG', '工作流 DAG', '워크플로 DAG')}
        subtitle={tr(
          'Topological fan-out/merge execution waves with human-in-the-loop approval gates.',
          '多节点拓扑编排、并行波次调度与人工审批检查点。',
          '병렬 실행 웨이브와 수동 승인 게이트를 포함한 토폴로지 워크플로.',
        )}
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
              <span>{tr('New Workflow', '新建工作流', '새 워크플로')}</span>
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
          title={tr('No Workflow DAGs yet', '还没有定义 DAG 工作流', '정의된 DAG 워크플로가 없습니다')}
          description={tr(
            'Design topological workflows with parallel waves and approval gates.',
            '编排分支扇出、并行 Agent 执行与人工确认检查点。点击下方一键创建模板：',
            '병렬 실행 웨이브와 승인 게이트가 포함된 워크플로를 설계하세요.',
          )}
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
              <span>{tr('New Workflow', '新建工作流', '새 워크플로')}</span>
            </UiButton>
          }
        />
      ) : (
        <div
          className="grid min-h-[520px] overflow-hidden rounded-2xl border lg:grid-cols-[250px_1fr]"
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
              <span>{tr('Workflows', '工作流列表', '워크플로')}</span>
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
                    {d.description || tr('Topological execution flow', '拓扑编排流水线', '토폴로지 실행 흐름')}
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
                      {selectedDag.description ||
                        tr('Topological multi-wave pipeline', '多波次拓扑调度流水线', '멀티 웨이브 파이프라인')}{' '}
                      ·{' '}
                      {tr(
                        `${parsedGraph.nodes.length} nodes · ${parsedGraph.edges.length} edges · ${effectiveWaves.length} waves`,
                        `${parsedGraph.nodes.length} 节点 · ${parsedGraph.edges.length} 连线 · ${effectiveWaves.length} 波次`,
                        `${parsedGraph.nodes.length} 노드 · ${parsedGraph.edges.length} 엣지 · ${effectiveWaves.length} 웨이브`,
                      )}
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
                        {executing
                          ? tr('Running...', '执行中...', '실행 중...')
                          : tr('Execute Run', '执行流水线', '실행하기')}
                      </span>
                    </UiButton>
                    <UiButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleDeleteDag(selectedDag.id)}
                      aria-label={tr('Delete DAG', '删除工作流', '워크플로 삭제')}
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
                        {tr(
                          'Human approval required to resume pipeline',
                          '流水线暂停：需要人工审批后继续后续波次',
                          '파이프라인 재개를 위해 수동 승인이 필요합니다',
                        )}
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
                                <span>{tr('Approve', '通过审批', '승인')}</span>
                              </UiButton>
                              <UiButton
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => void handleApproveNode(nodeId, false)}
                                className="gap-1"
                              >
                                <X className="h-3 w-3" />
                                <span>{tr('Reject', '驳回', '반려')}</span>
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
                        {tr('Upstream:', '上游:', '상위:')}{' '}
                        {parsedGraph.edges
                          .filter((e) => e.to === inspectedNode.id)
                          .map((e) => nodeMap.get(e.from)?.label ?? e.from)
                          .join(', ') || tr('None', '无', '없음')}
                      </span>
                      <ArrowRight className="h-3 w-3 opacity-50" />
                      <span>
                        {tr('Downstream:', '下游:', '하위:')}{' '}
                        {parsedGraph.edges
                          .filter((e) => e.from === inspectedNode.id)
                          .map((e) => nodeMap.get(e.to)?.label ?? e.to)
                          .join(', ') || tr('None', '无', '없음')}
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
                    <span>{tr('Execution History', '运行历史', '실행 기록')}</span>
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
                      {tr(
                        'No runs executed yet. Click "Execute Run" above to start.',
                        '暂未执行过该流水线，点击右上角「执行流水线」立即运行。',
                        '아직 실행 기록이 없습니다. 상단의 "실행하기"를 클릭하세요.',
                      )}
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
        title={tr('New Workflow DAG', '新建工作流 DAG', '새 워크플로 DAG')}
        subtitle={tr(
          'Define topological nodes and edges or start from a template preset.',
          '自定义多节点拓扑 JSON 或选择下方预设模板一键生成。',
          '템플릿을 선택하거나 노드/엣지 JSON을 정의하세요.',
        )}
        size="lg"
        footer={
          <>
            <UiButton
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setCreateOpen(false)}
            >
              {tr('Cancel', '取消', '취소')}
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
              <span>{tr('Validate & Save DAG', '验证并保存', '검증 후 저장')}</span>
            </UiButton>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="space-y-1.5">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {tr('Quick Templates', '预设模板', '빠른 템플릿')}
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
                  {isZh ? preset.nameZh : isKo ? preset.nameKo : preset.nameEn}
                </UiButton>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {tr('Workflow Name', '工作流名称', '워크플로 이름')}
              </span>
              <UiInput
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tr('Release Gate', '发版审批流水线', '릴리스 게이트')}
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {tr('Description (optional)', '简介（可选）', '설명 (선택)')}
              </span>
              <UiInput
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={tr('Multi-stage validation...', '多阶段并发审核与人工门禁...', '다단계 검증...')}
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
                  ? tr(
                      `Valid · ${modalPreview.nodes.length} nodes · ${modalPreview.edges.length} edges · ${modalPreview.waves.length} waves`,
                      `拓扑校验通过 · ${modalPreview.nodes.length} 节点 · ${modalPreview.edges.length} 连线 · ${modalPreview.waves.length} 波次`,
                      `유효 · ${modalPreview.nodes.length} 노드 · ${modalPreview.edges.length} 엣지`,
                    )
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
