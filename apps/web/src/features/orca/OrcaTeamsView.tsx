import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderGit2,
  GitBranchPlus,
  Layers,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Send,
  Square,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { isolateSessionWorktree } from '../../lib/engineeringApi';
import {
  discoverLocalModelsDualPlane,
  probeLocalServices,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { useI18n } from '../../i18n';
import { readLocalCliPrefs } from '../models/modelPrefs';
import { DEFAULT_CWD, type DiscoveredLocalModel } from '../workspace/workspaceTypes';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSelect,
  UiTextarea,
} from '../../components/ui';
import { runOrcaWorkerTask } from './orcaWorkerExecutor';

interface OrcaTeam {
  id: string;
  sessionId: string;
  accountId: string;
  title: string;
  leadHarness: string;
  status: string;
  createdAt: number;
  updatedAt: number;
}

interface OrcaWorkerView {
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

interface OrcaTeamDetailView {
  team: OrcaTeam;
  workers: OrcaWorkerView[];
}

interface OrcaSavedTeam {
  id: string;
  accountId: string;
  name: string;
  topologyJson: string;
  createdAt: number;
}

const HARNESS_OPTIONS = [
  'claude-code',
  'codex',
  'kimi-code',
  'deepseek-harness',
  'qoder',
  'qwen-code',
  'gemini-cli',
  'cursor-agent',
  'opencode',
  'pi',
  'agentscope',
  'mateone',
];

const ORCA_STARTERS = [
  {
    id: 'pr-squad',
    titleZh: 'PR 审查与修复小队',
    titleEn: 'PR Audit & Fix Squad',
    lead: 'claude-code',
    descZh: '主控分解审查任务，由 Codex 与 AgentScope 分别并行补全修复与测试。',
    descEn: 'Lead coordinates code review, fix patchers, and test verification workers.',
  },
  {
    id: 'fullstack',
    titleZh: 'Rust + Java 全栈开发组',
    titleEn: 'Full-Stack Feature Team',
    lead: 'claude-code',
    descZh: '按目录 worktree 隔离分工：Rust 网关、Java 领域与前端 UI 并行推进。',
    descEn: 'Parallel isolated worktrees across Rust runtime, Java DDD, and React UI.',
  },
];

export function OrcaTeamsView({
  onOpenSession,
}: {
  onOpenSession?: (sessionId: string) => void;
} = {}) {
  const { locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const [teams, setTeams] = useState<OrcaTeam[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrcaTeamDetailView | null>(null);
  const [savedTeams, setSavedTeams] = useState<OrcaSavedTeam[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [cliHarnesses, setCliHarnesses] = useState<LocalCliHarnessInfo[]>([]);
  const [localModels, setLocalModels] = useState<DiscoveredLocalModel[]>([]);
  const cliPrefsMap = useMemo(() => readLocalCliPrefs(), []);

  const [broadcastPrompt, setBroadcastPrompt] = useState('');
  const [workerTasks, setWorkerTasks] = useState<Record<string, string>>({});
  const [liveStreams, setLiveStreams] = useState<
    Record<string, { buffer: string; toolsCount: number; engine: string }>
  >({});
  const workerAbortRefs = useRef<Record<string, AbortController>>({});

  const [createOpen, setCreateOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);

  const [teamTitle, setTeamTitle] = useState('');
  const [teamLeadHarness, setTeamLeadHarness] = useState('claude-code');
  const [teamSessionId, setTeamSessionId] = useState('sess_orca_ui');

  const [workerName, setWorkerName] = useState('');
  const [workerRole, setWorkerRole] = useState('implementer');
  const [workerHarness, setWorkerHarness] = useState('codex');
  const [workerModel, setWorkerModel] = useState('');
  const [workerWorktree, setWorkerWorktree] = useState('');

  const [reportDrafts, setReportDrafts] = useState<Record<string, string>>({});
  const [presetName, setPresetName] = useState('');
  const [presetTopology, setPresetTopology] = useState(
    JSON.stringify(
      {
        leadHarness: 'claude-code',
        workers: [
          { name: 'backend-worker', role: 'implementer', harnessKind: 'codex', modelId: 'gpt-5.3-codex' },
          { name: 'reviewer-worker', role: 'reviewer', harnessKind: 'agentscope', modelId: 'qwen3-coder' },
        ],
      },
      null,
      2,
    ),
  );

  const loadDetail = useCallback(async (teamId: string) => {
    const res = await apiRequest<OrcaTeamDetailView>(`/api/v1/orca/teams/${teamId}`);
    setDetail(res);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [teamList, presetList] = await Promise.all([
        apiRequest<OrcaTeam[]>('/api/v1/orca/teams'),
        apiRequest<OrcaSavedTeam[]>('/api/v1/orca/saved-teams'),
      ]);
      setTeams(teamList);
      setSavedTeams(presetList);
      const nextId =
        selectedTeamId && teamList.some((item) => item.id === selectedTeamId)
          ? selectedTeamId
          : (teamList[0]?.id ?? null);
      setSelectedTeamId(nextId);
      if (nextId) {
        await loadDetail(nextId);
      } else {
        setDetail(null);
      }
    } finally {
      setLoading(false);
    }
  }, [loadDetail, selectedTeamId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void Promise.all([
      probeLocalServices().catch(() => ({ harnesses: [] })),
      discoverLocalModelsDualPlane().then((r) => r.report).catch(() => ({ models: [] })),
    ]).then(([probe, disc]) => {
      if (probe.harnesses) setCliHarnesses(probe.harnesses);
      setLocalModels(disc.models ?? []);
    });
  }, []);

  const handleRunSingleWorker = async (w: OrcaWorkerView, promptText?: string) => {
    if (!selectedTeamId || !detail) return;
    const taskPrompt = (promptText ?? workerTasks[w.id] ?? '').trim();
    if (!taskPrompt || liveStreams[w.id]) return;

    const controller = new AbortController();
    workerAbortRefs.current[w.id] = controller;
    setLiveStreams((prev) => ({
      ...prev,
      [w.id]: { buffer: '', toolsCount: 0, engine: w.harnessKind },
    }));

    try {
      const res = await runOrcaWorkerTask({
        worker: {
          teamTitle: detail.team.title,
          workerName: w.name,
          workerRole: w.role,
          harnessKind: w.harnessKind,
          modelId: w.modelId,
          worktreePath: w.worktreePath,
        },
        prompt: taskPrompt,
        cliHarnesses,
        cliPrefsMap,
        localModels,
        isZh,
        signal: controller.signal,
        onDelta: (delta) =>
          setLiveStreams((prev) =>
            prev[w.id]
              ? { ...prev, [w.id]: { ...prev[w.id], buffer: prev[w.id].buffer + delta } }
              : prev,
          ),
        onToolActivity: () =>
          setLiveStreams((prev) =>
            prev[w.id]
              ? { ...prev, [w.id]: { ...prev[w.id], toolsCount: prev[w.id].toolsCount + 1 } }
              : prev,
          ),
      });
      await apiRequest(`/api/v1/orca/teams/${selectedTeamId}/workers/${w.id}/report`, {
        method: 'POST',
        body: JSON.stringify({
          status: 'done',
          reportText: `[${res.engine} · ${res.inputTokens + res.outputTokens} tok]\n${res.text}`,
        }),
      });
      if (!promptText) {
        setWorkerTasks((prev) => ({ ...prev, [w.id]: '' }));
      }
      await loadDetail(selectedTeamId);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setNotice(e instanceof Error ? e.message : 'Worker execution failed');
      }
    } finally {
      delete workerAbortRefs.current[w.id];
      setLiveStreams((prev) => {
        const copy = { ...prev };
        delete copy[w.id];
        return copy;
      });
    }
  };

  const handleBroadcastMission = async () => {
    if (!detail || !broadcastPrompt.trim()) return;
    const mission = broadcastPrompt.trim();
    setBroadcastPrompt('');
    await Promise.all(detail.workers.map((w) => handleRunSingleWorker(w, mission)));
  };

  const handleIsolateWorkerWorktree = async (w: OrcaWorkerView) => {
    if (!selectedTeamId) return;
    try {
      const slug = `orca-${w.name}-${w.id.slice(-5)}`.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
      const wt = await isolateSessionWorktree(DEFAULT_CWD, slug);
      await apiRequest(`/api/v1/orca/teams/${selectedTeamId}/workers/${w.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ worktreePath: wt.path }),
      }).catch(() => null);
      setDetail((cur) =>
        cur
          ? {
              ...cur,
              workers: cur.workers.map((item) =>
                item.id === w.id ? { ...item, worktreePath: wt.path } : item,
              ),
            }
          : cur,
      );
      setNotice(isZh ? `已为 ${w.name} 分配独立 Worktree：${wt.path}` : `Isolated worktree ready: ${wt.path}`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to isolate worktree');
    }
  };

  const handleCreateTeam = async () => {
    if (!teamTitle.trim()) return;
    const created = await apiRequest<OrcaTeam>('/api/v1/orca/teams', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: teamSessionId.trim() || undefined,
        title: teamTitle.trim(),
        leadHarness: teamLeadHarness,
      }),
    });
    setTeamTitle('');
    setCreateOpen(false);
    setSelectedTeamId(created.id);
    setNotice(isZh ? `已组建 Orca 团队「${created.title}」` : `Created Orca team "${created.title}".`);
    await refresh();
  };

  const handleSpawnWorker = async () => {
    if (!selectedTeamId || !workerName.trim()) return;
    await apiRequest(`/api/v1/orca/teams/${selectedTeamId}/workers`, {
      method: 'POST',
      body: JSON.stringify({
        name: workerName.trim(),
        role: workerRole,
        harnessKind: workerHarness,
        modelId: workerModel.trim() || undefined,
        worktreePath: workerWorktree.trim() || undefined,
      }),
    });
    setWorkerName('');
    setWorkerModel('');
    setWorkerWorktree('');
    await loadDetail(selectedTeamId);
  };

  const handleSubmitReport = async (workerId: string) => {
    if (!selectedTeamId) return;
    const text = (reportDrafts[workerId] ?? '').trim() || 'Worker milestone report';
    await apiRequest(`/api/v1/orca/teams/${selectedTeamId}/workers/${workerId}/report`, {
      method: 'POST',
      body: JSON.stringify({ status: 'done', reportText: text }),
    });
    setReportDrafts((prev) => ({ ...prev, [workerId]: '' }));
    await loadDetail(selectedTeamId);
  };

  const handleAcknowledge = async (workerId: string) => {
    if (!selectedTeamId) return;
    await apiRequest(`/api/v1/orca/teams/${selectedTeamId}/workers/${workerId}/ack`, {
      method: 'POST',
    });
    await loadDetail(selectedTeamId);
  };

  const handleSavePreset = async () => {
    if (!presetName.trim() || !presetTopology.trim()) return;
    await apiRequest('/api/v1/orca/saved-teams', {
      method: 'POST',
      body: JSON.stringify({
        name: presetName.trim(),
        topologyJson: presetTopology.trim(),
      }),
    });
    setPresetName('');
    setNotice(isZh ? '已保存团队拓扑预设' : 'Saved Orca team preset.');
    await refresh();
  };

  const handleLaunchPreset = async (presetId: string) => {
    const launched = await apiRequest<OrcaTeamDetailView>(`/api/v1/orca/saved-teams/${presetId}/launch`, {
      method: 'POST',
      body: JSON.stringify({ sessionId: teamSessionId.trim() || undefined }),
    });
    setSelectedTeamId(launched.team.id);
    setDetail(launched);
    setPresetsOpen(false);
    setNotice(`Launched mixed-harness team "${launched.team.title}" (${launched.workers.length} workers).`);
    await refresh();
  };

  const handleDeletePreset = async (presetId: string) => {
    await apiRequest(`/api/v1/orca/saved-teams/${presetId}`, { method: 'DELETE' });
    await refresh();
  };

  const attentionCount = detail?.workers.filter((w) => w.needsAttention).length ?? 0;
  const totalPresetCount = ORCA_STARTERS.length + savedTeams.length;

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<Users className="h-5 w-5 shrink-0" />}
        title={isZh ? 'Orca 多智能体团队' : 'Orca Teams'}
        subtitle={
          isZh
            ? '多引擎协作分工、独立 Git Worktree 隔离执行与统一 Worker 汇报确认流。'
            : 'Lead decomposition, isolated git worktree workers, and mixed-harness presets.'
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => setPresetsOpen(true)}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium leading-none"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{isZh ? `团队预设 (${totalPresetCount})` : `Presets (${totalPresetCount})`}</span>
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              aria-label="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                setTeamTitle('');
                setCreateOpen(true);
              }}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{isZh ? '新建团队' : 'New Team'}</span>
            </button>
          </>
        }
      />

      {notice && (
        <div
          className="flex items-center justify-between rounded-xl border px-4 py-2 text-xs"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-60">✕</button>
        </div>
      )}

      {teams.length === 0 && !loading ? (
        <UiEmptyState
          icon={<Users className="h-6 w-6" />}
          title={isZh ? '组建第一个 Orca 协作团队' : 'Create your first Orca Team'}
          description={
            isZh
              ? '让多个异构智能体在独立 Git Worktree 中并行编写代码、互审并与你同步进度。'
              : 'Orchestrate multiple agent workers in parallel isolated worktrees.'
          }
          action={
            <button
              type="button"
              onClick={() => {
                setTeamTitle('');
                setCreateOpen(true);
              }}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '新建团队' : 'New Team'}</span>
            </button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {ORCA_STARTERS.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  setTeamTitle(isZh ? tpl.titleZh : tpl.titleEn);
                  setTeamLeadHarness(tpl.lead);
                  setCreateOpen(true);
                }}
                className="mo-hover flex cursor-pointer flex-col justify-between gap-2 rounded-2xl border p-4 text-left"
                style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold">{isZh ? tpl.titleZh : tpl.titleEn}</span>
                  <span
                    className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                    style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                  >
                    Lead: {tpl.lead}
                  </span>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                  {isZh ? tpl.descZh : tpl.descEn}
                </p>
              </button>
            ))}
          </div>
        </UiEmptyState>
      ) : (
        <div
          className="grid min-h-[520px] overflow-hidden rounded-2xl border lg:grid-cols-[280px_1fr]"
          style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
        >
          <aside
            className="space-y-1.5 border-b p-3 lg:border-b-0 lg:border-r"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? `活跃团队 (${teams.length})` : `Active Teams (${teams.length})`}
            </div>
            {teams.map((tm) => {
              const active = tm.id === selectedTeamId;
              return (
                <button
                  key={tm.id}
                  type="button"
                  onClick={() => {
                    setSelectedTeamId(tm.id);
                    void loadDetail(tm.id);
                  }}
                  className={`w-full cursor-pointer rounded-xl border p-3 text-left ${
                    active ? 'shadow-2xs' : 'mo-hover border-transparent'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
                    borderColor: active ? 'var(--mo-border-default)' : 'transparent',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">{tm.title}</span>
                    <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>{tm.leadHarness}</span>
                  </div>
                  <div className="mt-1 truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {tm.sessionId} · {tm.status}
                  </div>
                </button>
              );
            })}
          </aside>

          <section className="p-6 space-y-4">
            {detail && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold">{detail.team.title}</h2>
                    <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      Lead: {detail.team.leadHarness} · Workers: {detail.workers.length}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onOpenSession && detail.team.sessionId && (
                      <button
                        type="button"
                        onClick={() => onOpenSession(detail.team.sessionId)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                      >
                        <MessageSquare className="h-3 w-3" />
                        <span>{isZh ? '进入关联对话' : 'Open Chat'}</span>
                      </button>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                        attentionCount > 0 ? 'bg-amber-500/20 text-amber-500' : 'bg-emerald-500/15 text-emerald-500'
                      }`}
                    >
                      {attentionCount > 0 ? (
                        <>
                          <AlertCircle className="h-3.5 w-3.5" />
                          {attentionCount} Needs Attention
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Inbox Clear
                        </>
                      )}
                    </span>
                  </div>
                </div>

                {detail.workers.length > 0 && (
                  <div
                    className="flex flex-wrap items-center gap-2 rounded-xl border p-2.5"
                    style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                  >
                    <UiInput
                      value={broadcastPrompt}
                      onChange={(e) => setBroadcastPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleBroadcastMission();
                        }
                      }}
                      placeholder={
                        isZh
                          ? '并行广播团队任务给所有 Worker（各自结合角色与 Worktree 执行）...'
                          : 'Broadcast mission to all team workers in parallel...'
                      }
                      className="min-w-[200px] flex-1"
                    />
                    {Object.keys(liveStreams).length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          Object.values(workerAbortRefs.current).forEach((c) => c.abort());
                        }}
                        className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-red-500 px-3 text-xs font-medium text-white"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        <span>{isZh ? '全部停止' : 'Stop All'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!broadcastPrompt.trim()}
                        onClick={() => void handleBroadcastMission()}
                        className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium disabled:opacity-45"
                        style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                      >
                        <Zap className="h-3.5 w-3.5" />
                        <span>{isZh ? '并行运行全部' : 'Run All Workers'}</span>
                      </button>
                    )}
                  </div>
                )}

                <div
                  className="grid gap-2 border-t pt-3 sm:grid-cols-2 lg:grid-cols-[1.15fr_1fr_1.15fr_1.35fr_auto]"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <UiInput
                    value={workerName}
                    onChange={(e) => setWorkerName(e.target.value)}
                    placeholder={isZh ? 'Worker 名称' : 'Worker name'}
                  />
                  <UiSelect
                    variant="field"
                    ariaLabel="Worker Role"
                    value={workerRole}
                    onChange={setWorkerRole}
                    options={[
                      { value: 'implementer', label: 'implementer' },
                      { value: 'reviewer', label: 'reviewer' },
                      { value: 'researcher', label: 'researcher' },
                      { value: 'architect', label: 'architect' },
                    ]}
                  />
                  <UiSelect
                    variant="field"
                    ariaLabel="Worker Harness"
                    value={workerHarness}
                    onChange={setWorkerHarness}
                    options={HARNESS_OPTIONS.map((h) => ({ value: h, label: h }))}
                  />
                  <UiInput
                    value={workerWorktree}
                    onChange={(e) => setWorkerWorktree(e.target.value)}
                    placeholder={isZh ? 'Worktree 路径（可选）' : 'Worktree (optional)'}
                  />
                  <button
                    type="button"
                    onClick={() => void handleSpawnWorker()}
                    className="inline-flex h-9 cursor-pointer items-center justify-center gap-1 rounded-lg px-3 text-xs font-medium"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Spawn
                  </button>
                </div>

                <div className="space-y-2.5">
                  {detail.workers.map((w) => (
                    <div
                      key={w.id}
                      className="space-y-2 rounded-xl border p-3.5"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: w.needsAttention ? '#f59e0b' : 'var(--mo-border-default)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold">{w.name}</span>
                          <span className="rounded-full px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)' }}>
                            {w.role}
                          </span>
                          <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] text-blue-500">
                            {w.harnessKind}
                          </span>
                          {w.worktreePath && (
                            <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                              <FolderGit2 className="h-3 w-3" />
                              {w.worktreePath}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {!w.worktreePath && (
                            <button
                              type="button"
                              onClick={() => void handleIsolateWorkerWorktree(w)}
                              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px]"
                              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                              title={isZh ? '为该 Worker 创建独立 Git Worktree' : 'Provision isolated Git worktree'}
                            >
                              <GitBranchPlus className="h-3 w-3" />
                              <span>{isZh ? '隔离 Worktree' : 'Worktree'}</span>
                            </button>
                          )}
                          <span className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
                            {liveStreams[w.id] ? 'RUNNING' : w.status}
                          </span>
                          {w.needsAttention && (
                            <button
                              type="button"
                              onClick={() => void handleAcknowledge(w.id)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium text-amber-500"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Acknowledge
                            </button>
                          )}
                        </div>
                      </div>

                      {liveStreams[w.id] && (
                        <div className="rounded-lg border px-3 py-2 text-xs" style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}>
                          <div className="mb-1 flex items-center justify-between text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            <span className="animate-pulse font-medium">
                              {liveStreams[w.id].engine} · {isZh ? '实时执行中...' : 'Running live...'}
                            </span>
                            {liveStreams[w.id].toolsCount > 0 && (
                              <span className="font-mono">{liveStreams[w.id].toolsCount} tools</span>
                            )}
                          </div>
                          {liveStreams[w.id].buffer && (
                            <RichAnswerCard content={liveStreams[w.id].buffer} isStreaming />
                          )}
                        </div>
                      )}

                      {!liveStreams[w.id] && w.lastReportText && (
                        <div className="rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: 'var(--mo-composer-bg)' }}>
                          <RichAnswerCard content={w.lastReportText} />
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2">
                        <UiInput
                          value={workerTasks[w.id] ?? ''}
                          onChange={(e) => setWorkerTasks((prev) => ({ ...prev, [w.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleRunSingleWorker(w);
                            }
                          }}
                          placeholder={isZh ? '给该 Worker 下发实时执行任务...' : 'Assign live task for this worker...'}
                          className="min-w-[180px] flex-1"
                        />
                        {liveStreams[w.id] ? (
                          <button
                            type="button"
                            onClick={() => workerAbortRefs.current[w.id]?.abort()}
                            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-red-500 px-3 text-xs font-medium text-white"
                          >
                            <Square className="h-3 w-3 fill-current" />
                            <span>{isZh ? '停止' : 'Stop'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!(workerTasks[w.id] ?? '').trim()}
                            onClick={() => void handleRunSingleWorker(w)}
                            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-3 text-xs font-medium disabled:opacity-45"
                            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                          >
                            <Play className="h-3 w-3" />
                            <span>{isZh ? '运行 Worker' : 'Run Worker'}</span>
                          </button>
                        )}
                      </div>

                      <div className="flex gap-2">
                        <UiInput
                          value={reportDrafts[w.id] ?? ''}
                          onChange={(e) => setReportDrafts((prev) => ({ ...prev, [w.id]: e.target.value }))}
                          placeholder={isZh ? '或直接记录人工里程碑汇报...' : 'Or log manual milestone report...'}
                          className="min-w-0 flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSubmitReport(w.id)}
                          className="mo-hover inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-3 text-xs font-medium"
                          style={{ borderColor: 'var(--mo-border-default)' }}
                        >
                          <Send className="h-3 w-3" />
                          Report
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* New Orca Team Modal */}
      <UiModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={isZh ? '新建 Orca 协作团队' : 'New Orca Team'}
        size="md"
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
              disabled={!teamTitle.trim()}
              onClick={() => void handleCreateTeam()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '创建团队' : 'Create Team'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>{isZh ? '团队名称' : 'Team Title'}</span>
            <UiInput
              value={teamTitle}
              onChange={(e) => setTeamTitle(e.target.value)}
              placeholder="PR Audit & Fix"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>{isZh ? '主控引擎' : 'Lead Harness'}</span>
              <UiSelect
                variant="field"
                ariaLabel="Team Lead Harness"
                value={teamLeadHarness}
                onChange={setTeamLeadHarness}
                options={HARNESS_OPTIONS.map((h) => ({ value: h, label: h }))}
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>Session ID</span>
              <UiInput value={teamSessionId} onChange={(e) => setTeamSessionId(e.target.value)} />
            </label>
          </div>
        </div>
      </UiModal>

      {/* Saved Presets Modal */}
      <UiModal
        open={presetsOpen}
        onClose={() => setPresetsOpen(false)}
        title={isZh ? '混合引擎团队预设' : 'Saved Mixed-Harness Presets'}
        size="lg"
      >
        <div className="space-y-4 text-xs">
          <div className="space-y-2">
            <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              {isZh ? '内置协作模板' : 'Built-in Team Templates'}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {ORCA_STARTERS.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setPresetsOpen(false);
                    setTeamTitle(isZh ? tpl.titleZh : tpl.titleEn);
                    setTeamLeadHarness(tpl.lead);
                    setCreateOpen(true);
                  }}
                  className="mo-hover flex cursor-pointer flex-col justify-between gap-1.5 rounded-xl border p-3 text-left"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{isZh ? tpl.titleZh : tpl.titleEn}</span>
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                      style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {tpl.lead}
                    </span>
                  </div>
                  <div className="text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh ? tpl.descZh : tpl.descEn}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {savedTeams.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {savedTeams.map((preset) => (
                <div
                  key={preset.id}
                  className="flex items-center justify-between gap-2 rounded-xl border p-3"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{preset.name}</div>
                    <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>{preset.topologyJson}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleLaunchPreset(preset.id)}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <Play className="h-3 w-3" />
                      Launch
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePreset(preset.id)}
                      className="cursor-pointer rounded p-1 text-red-500 hover:bg-red-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
            <div className="flex gap-2">
              <UiInput
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Preset name (e.g. Claude+Codex+AgentScope)"
                className="flex-1"
              />
              <button
                type="button"
                onClick={() => void handleSavePreset()}
                className="mo-hover inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-3 text-xs font-medium"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                Save Preset
              </button>
            </div>
            <UiTextarea
              rows={5}
              value={presetTopology}
              onChange={(e) => setPresetTopology(e.target.value)}
              className="font-mono text-[11px]"
            />
          </div>
        </div>
      </UiModal>
    </div>
  );
}
