import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GitMerge,
  Layers,
  MessageSquare,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { copyTextToClipboard } from '../../lib/clipboard';
import { getConnectionConfig } from '../../lib/connection';
import { isolateSessionWorktree } from '../../lib/engineeringApi';
import {
  discoverLocalModelsDualPlane,
  probeLocalServices,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { useI18n } from '../../i18n';
import { readLocalCliPrefs } from '../models/modelPrefs';
import { normalizeBotProfile, type RawBotProfile } from '../bots/companionTypes';
import { DEFAULT_CWD, type DiscoveredLocalModel } from '../workspace/workspaceTypes';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSelect,
  UiStatusBadge,
  UiTextarea,
} from '../../components/ui';
import { OrcaTimelinePanel } from './OrcaTimelinePanel';
import { OrcaWorkerCard } from './OrcaWorkerCard';
import {
  HARNESS_OPTIONS,
  ORCA_STARTERS,
  defaultPermissionForRole,
  type OrcaSavedTeam,
  type OrcaTeam,
  type OrcaTeamDetailView,
  type OrcaWorkerView,
} from './orcaTypes';
import {
  runOrcaLeadPlan,
  runOrcaLeadSynthesis,
  runOrcaWorkerTask,
} from './orcaWorkerExecutor';

interface DeviceOption {
  id: string;
  name: string;
  platform: string;
}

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
  const [companions, setCompanions] = useState<RawBotProfile[]>([]);
  const [devices, setDevices] = useState<DeviceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [cliHarnesses, setCliHarnesses] = useState<LocalCliHarnessInfo[]>([]);
  const [localModels, setLocalModels] = useState<DiscoveredLocalModel[]>([]);
  const cliPrefsMap = useMemo(() => readLocalCliPrefs(), []);

  const [missionMode, setMissionMode] = useState<'auto_plan' | 'broadcast'>('auto_plan');
  const [missionPrompt, setMissionPrompt] = useState('');
  const [synthesizing, setSynthesizing] = useState(false);
  const [workerTasks, setWorkerTasks] = useState<Record<string, string>>({});
  const [reportDrafts, setReportDrafts] = useState<Record<string, string>>({});
  const [liveStreams, setLiveStreams] = useState<
    Record<string, { buffer: string; toolsCount: number; engine: string }>
  >({});
  const workerAbortRefs = useRef<Record<string, AbortController>>({});

  const [createOpen, setCreateOpen] = useState(false);
  const [spawnOpen, setSpawnOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [diffModal, setDiffModal] = useState<{
    worker: OrcaWorkerView;
    diffText: string;
    loading: boolean;
    merging: boolean;
  } | null>(null);

  const [teamTitle, setTeamTitle] = useState('');
  const [teamLeadHarness, setTeamLeadHarness] = useState('claude-code');
  const [teamSessionId, setTeamSessionId] = useState('sess_orca_ui');

  const [selectedCompanionId, setSelectedCompanionId] = useState('');
  const [workerName, setWorkerName] = useState('');
  const [workerRole, setWorkerRole] = useState('implementer');
  const [workerHarness, setWorkerHarness] = useState('codex');
  const [workerModel, setWorkerModel] = useState('');
  const [workerPermission, setWorkerPermission] = useState<'default' | 'plan' | 'acceptEdits'>('default');
  const [workerWorktree, setWorkerWorktree] = useState('');
  const [workerHostDeviceId, setWorkerHostDeviceId] = useState('');

  const [presetName, setPresetName] = useState('');
  const [presetTopology, setPresetTopology] = useState(
    JSON.stringify(
      {
        leadHarness: 'claude-code',
        workers: [
          { name: 'backend-worker', role: 'implementer', harnessKind: 'codex', permissionMode: 'acceptEdits' },
          { name: 'reviewer-worker', role: 'reviewer', harnessKind: 'kimi-code', permissionMode: 'plan' },
        ],
      },
      null,
      2,
    ),
  );

  const loadDetail = useCallback(async (teamId: string) => {
    const res = await apiRequest<OrcaTeamDetailView>(`/api/v1/orca/teams/${encodeURIComponent(teamId)}`);
    setDetail(res);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [teamList, presetList, botList, deviceList] = await Promise.all([
        apiRequest<OrcaTeam[]>('/api/v1/orca/teams').catch(() => []),
        apiRequest<OrcaSavedTeam[]>('/api/v1/orca/saved-teams').catch(() => []),
        apiRequest<RawBotProfile[]>('/api/v1/bots').catch(() => []),
        apiRequest<DeviceOption[]>('/api/v1/devices').catch(() => []),
      ]);
      setTeams(Array.isArray(teamList) ? teamList : []);
      setSavedTeams(Array.isArray(presetList) ? presetList : []);
      setCompanions(Array.isArray(botList) ? botList : []);
      setDevices(Array.isArray(deviceList) ? deviceList : []);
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

  const companionPromptMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const raw of companions) {
      const norm = normalizeBotProfile(raw);
      const inst = [norm.rolePrompt, norm.systemInstructions].filter(Boolean).join('\n');
      if (inst) map.set(norm.id, inst);
    }
    return map;
  }, [companions]);

  const handleRunSingleWorker = async (w: OrcaWorkerView, promptText?: string) => {
    if (!selectedTeamId || !detail) return null;
    const taskPrompt = (promptText ?? workerTasks[w.id] ?? '').trim();
    if (!taskPrompt || liveStreams[w.id]) return null;

    const controller = new AbortController();
    workerAbortRefs.current[w.id] = controller;
    setLiveStreams((prev) => ({
      ...prev,
      [w.id]: { buffer: '', toolsCount: 0, engine: w.harnessKind },
    }));

    try {
      await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/workers/${encodeURIComponent(w.id)}/dispatch`, {
        method: 'POST',
        body: JSON.stringify({ task: taskPrompt }),
      }).catch(() => null);

      const res = await runOrcaWorkerTask({
        worker: {
          teamTitle: detail.team.title,
          workerName: w.name,
          workerRole: w.role,
          harnessKind: w.harnessKind,
          modelId: w.modelId,
          worktreePath: w.worktreePath,
          permissionMode: w.permissionMode,
          systemPrompt: w.companionId ? companionPromptMap.get(w.companionId) : undefined,
        },
        prompt: taskPrompt,
        cliHarnesses,
        cliPrefsMap,
        localModels,
        isZh,
        signal: controller.signal,
        onDelta: (delta) =>
          setLiveStreams((prev) =>
            prev[w.id] ? { ...prev, [w.id]: { ...prev[w.id], buffer: prev[w.id].buffer + delta } } : prev,
          ),
        onToolActivity: () =>
          setLiveStreams((prev) =>
            prev[w.id] ? { ...prev, [w.id]: { ...prev[w.id], toolsCount: prev[w.id].toolsCount + 1 } } : prev,
          ),
      });

      const formatted = `[${res.engine} · ${res.inputTokens + res.outputTokens} tok]\n${res.text}`;
      await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/workers/${encodeURIComponent(w.id)}/report`, {
        method: 'POST',
        body: JSON.stringify({ status: 'done', reportText: formatted }),
      });
      if (!promptText) {
        setWorkerTasks((prev) => ({ ...prev, [w.id]: '' }));
      }
      await loadDetail(selectedTeamId);
      return formatted;
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        const msg = e instanceof Error ? e.message : 'Worker execution failed';
        setNotice(msg);
        await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/workers/${encodeURIComponent(w.id)}/report`, {
          method: 'POST',
          body: JSON.stringify({ status: 'error', reportText: msg }),
        }).catch(() => null);
        await loadDetail(selectedTeamId);
      }
      return null;
    } finally {
      delete workerAbortRefs.current[w.id];
      setLiveStreams((prev) => {
        const copy = { ...prev };
        delete copy[w.id];
        return copy;
      });
    }
  };

  const handleRunMission = async () => {
    if (!detail || !selectedTeamId || !missionPrompt.trim()) return;
    const mission = missionPrompt.trim();
    setMissionPrompt('');

    if (missionMode === 'broadcast') {
      await Promise.all(detail.workers.map((w) => handleRunSingleWorker(w, mission)));
      return;
    }

    const planCtrl = new AbortController();
    setNotice(isZh ? '正在按角色分配任务…' : 'Lead coordinator decomposing mission...');
    const { assignments, planSummary } = await runOrcaLeadPlan({
      teamTitle: detail.team.title,
      leadHarness: detail.team.leadHarness,
      mission,
      workers: detail.workers,
      cliHarnesses,
      cliPrefsMap,
      localModels,
      isZh,
      signal: planCtrl.signal,
    });
    await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        senderName: `Lead (${detail.team.leadHarness})`,
        kind: 'plan',
        content: `${planSummary}\n\n${detail.workers.map((w) => `- ${w.name}: ${assignments[w.id] ?? mission}`).join('\n')}`,
      }),
    }).catch(() => null);
    await loadDetail(selectedTeamId);

    const results = await Promise.all(
      detail.workers.map(async (w) => {
        const sub = assignments[w.id] ?? mission;
        const out = await handleRunSingleWorker(w, sub);
        return out ? { name: w.name, role: w.role, harnessKind: w.harnessKind, reportText: out } : null;
      }),
    );

    const validReports = results.filter(
      (r): r is { name: string; role: string; harnessKind: string; reportText: string } => Boolean(r),
    );
    if (validReports.length > 0) {
      await handleSynthesizeTeam(mission, validReports);
    }
  };

  const handleSynthesizeTeam = async (
    missionHint?: string,
    overrideReports?: Array<{ name: string; role: string; harnessKind: string; reportText: string }>,
  ) => {
    if (!detail || !selectedTeamId || synthesizing) return;
    const reports =
      overrideReports ??
      detail.workers
        .filter((w) => w.lastReportText?.trim())
        .map((w) => ({
          name: w.name,
          role: w.role,
          harnessKind: w.harnessKind,
          reportText: w.lastReportText!,
        }));
    if (reports.length === 0) {
      setNotice(isZh ? '还没有成员提交报告' : 'No worker reports yet to synthesize');
      return;
    }
    setSynthesizing(true);
    const ctrl = new AbortController();
    try {
      const summary = await runOrcaLeadSynthesis({
        teamTitle: detail.team.title,
        leadHarness: detail.team.leadHarness,
        mission: missionHint ?? detail.team.title,
        workers: reports,
        cliHarnesses,
        cliPrefsMap,
        localModels,
        isZh,
        signal: ctrl.signal,
      });
      await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/synthesis`, {
        method: 'POST',
        body: JSON.stringify({ summary }),
      });
      await loadDetail(selectedTeamId);
      setNotice(isZh ? '已汇总收到的报告' : 'Lead synthesis delivery generated');
    } finally {
      setSynthesizing(false);
    }
  };

  const handleIsolateWorkerWorktree = async (w: OrcaWorkerView) => {
    if (!selectedTeamId) return;
    try {
      const slug = `orca-${w.name}-${w.id.slice(-5)}`.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
      const wt = await isolateSessionWorktree(DEFAULT_CWD, slug);
      await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/workers/${encodeURIComponent(w.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ worktreePath: wt.path, worktreeBranch: wt.branch }),
      }).catch(() => null);
      await loadDetail(selectedTeamId);
      setNotice(isZh ? `已为 ${w.name} 分配独立 Worktree：${wt.path}` : `Isolated worktree ready: ${wt.path}`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to isolate worktree');
    }
  };

  const handleInspectDiff = async (w: OrcaWorkerView) => {
    if (!w.worktreePath) return;
    setDiffModal({ worker: w, diffText: '', loading: true, merging: false });
    try {
      const runtimeBase = (getConnectionConfig().localRuntimeUrl || 'http://127.0.0.1:8082').replace(/\/+$/, '');
      const res = await fetch(`${runtimeBase}/v1/git/diff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo_dir: w.worktreePath, staged: false }),
      });
      const json = (await res.json()) as { diff?: string; error?: string };
      setDiffModal({
        worker: w,
        diffText: json.diff?.trim() || (isZh ? '没有未暂存的差异。请另查暂存区、新文件和提交记录。' : 'No unstaged changes in this worktree.'),
        loading: false,
        merging: false,
      });
    } catch (e) {
      setDiffModal({
        worker: w,
        diffText: e instanceof Error ? e.message : 'Failed to fetch worktree diff',
        loading: false,
        merging: false,
      });
    }
  };

  const handleMergeWorktree = async (w: OrcaWorkerView) => {
    if (!w.worktreePath || !selectedTeamId) return;
    setDiffModal((prev) => (prev ? { ...prev, merging: true } : prev));
    try {
      const res = await apiRequest<{ summary: string }>('/api/v1/orca/worktree/merge', {
        method: 'POST',
        body: JSON.stringify({
          repoDir: DEFAULT_CWD,
          worktreePath: w.worktreePath,
          commitMessage: `feat(orca): merge ${w.name} (${w.role}) worktree`,
          cleanup: true,
        }),
      });
      await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/workers/${encodeURIComponent(w.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ worktreePath: '', worktreeBranch: '' }),
      }).catch(() => null);
      setDiffModal(null);
      await loadDetail(selectedTeamId);
      setNotice(res.summary || (isZh ? '已合入原仓库当前分支并清理工作树' : 'Merged worktree and cleaned up'));
    } catch (e) {
      setDiffModal((prev) => (prev ? { ...prev, merging: false } : prev));
      setNotice(e instanceof Error ? e.message : 'Failed to merge worktree');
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

  const handlePickCompanion = (botId: string) => {
    setSelectedCompanionId(botId);
    const bot = companions.find((b) => b.id === botId);
    if (!bot) return;
    const norm = normalizeBotProfile(bot);
    setWorkerName(norm.name);
    setWorkerHarness(norm.defaultHarness || 'codex');
    setWorkerModel(norm.defaultModel ?? '');
    setWorkerPermission(norm.capabilities.permissionPolicy);
    if (norm.avatar.linkedWorkspace) setWorkerWorktree(norm.avatar.linkedWorkspace);
  };

  const handleSpawnWorker = async () => {
    if (!selectedTeamId || !workerName.trim()) return;
    await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/workers`, {
      method: 'POST',
      body: JSON.stringify({
        name: workerName.trim(),
        role: workerRole,
        harnessKind: workerHarness,
        modelId: workerModel.trim() || undefined,
        permissionMode: workerPermission,
        worktreePath: workerWorktree.trim() || undefined,
        hostDeviceId: workerHostDeviceId.trim() || undefined,
        companionId: selectedCompanionId.trim() || undefined,
      }),
    });
    setSelectedCompanionId('');
    setWorkerName('');
    setWorkerModel('');
    setWorkerWorktree('');
    setWorkerHostDeviceId('');
    setSpawnOpen(false);
    await loadDetail(selectedTeamId);
  };

  const handleStarterQuickCreate = async (starter: (typeof ORCA_STARTERS)[number]) => {
    const title = isZh ? starter.titleZh : starter.titleEn;
    const team = await apiRequest<OrcaTeam>('/api/v1/orca/teams', {
      method: 'POST',
      body: JSON.stringify({ title, leadHarness: starter.lead }),
    });
    if (starter.id === 'pr-squad') {
      await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(team.id)}/workers`, {
        method: 'POST',
        body: JSON.stringify({ name: 'patch-author', role: 'implementer', harnessKind: 'codex', permissionMode: 'acceptEdits' }),
      });
      await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(team.id)}/workers`, {
        method: 'POST',
        body: JSON.stringify({ name: 'audit-reviewer', role: 'reviewer', harnessKind: 'kimi-code', permissionMode: 'plan' }),
      });
    } else {
      await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(team.id)}/workers`, {
        method: 'POST',
        body: JSON.stringify({ name: 'rust-backend', role: 'implementer', harnessKind: 'codex' }),
      });
      await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(team.id)}/workers`, {
        method: 'POST',
        body: JSON.stringify({ name: 'ui-architect', role: 'architect', harnessKind: 'claude-code', permissionMode: 'plan' }),
      });
    }
    setSelectedTeamId(team.id);
    await refresh();
  };

  const attentionCount = detail?.workers.filter((w) => w.needsAttention).length ?? 0;
  const pendingGatesCount =
    detail?.messages?.filter((m) => m.kind === 'gate' && m.gateStatus === 'pending').length ?? 0;
  const runningCount = Object.keys(liveStreams).length;

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-3.5">
      <UiPageHeader
        icon={<Users className="h-5 w-5" style={{ color: 'var(--mo-fg-primary)' }} />}
        title={isZh ? 'Orca 协同团队' : 'Orca Orchestration'}
        subtitle={
          isZh
            ? '让成员分头处理任务，在时间线里查看汇报、回复问题和处理审批。'
            : 'Divide the work among team members, then review reports, questions and approvals in the timeline.'
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => setPresetsOpen(true)}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{isZh ? '预设模板' : 'Presets'} ({savedTeams.length})</span>
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-primary)' }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isZh ? '刷新' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              data-testid="orca-create-team-btn"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '创建团队' : 'New Team'}</span>
            </button>
          </>
        }
      />

      {notice && (
        <div
          className="flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            ×
          </button>
        </div>
      )}

      {teams.length === 0 ? (
        <div className="space-y-4">
          <UiEmptyState
            icon={<Users className="h-6 w-6" />}
            title={isZh ? '尚未创建 Orca 协同团队' : 'No Orca teams yet'}
            description={
              isZh
                ? '先选一个团队模板，或自己指定成员和职责。开始任务前，确认每位成员的引擎都能运行。'
                : 'Choose a preset or define your own roles. Check each member’s engine before starting a task.'
            }
            action={
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isZh ? '创建自定义团队' : 'Create Custom Team'}</span>
              </button>
            }
          />
          <div className="grid gap-3 md:grid-cols-2">
            {ORCA_STARTERS.map((s) => (
              <div
                key={s.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{isZh ? s.titleZh : s.titleEn}</span>
                    <span className="rounded-full px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)' }}>
                      Lead: {s.lead}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh ? s.descZh : s.descEn}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleStarterQuickCreate(s)}
                  className="inline-flex h-8 w-fit cursor-pointer items-center gap-1 rounded-full px-3.5 text-xs font-medium transition-opacity hover:opacity-90"
                  style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isZh ? '一键组建并试用' : 'Launch Starter'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[270px_minmax(0,1fr)]">
          {/* Left Teams Rail */}
          <div
            className="space-y-1.5 rounded-2xl border p-3"
            style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
          >
            {teams.map((t) => {
              const active = t.id === selectedTeamId;
              return (
                <div
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedTeamId(t.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedTeamId(t.id);
                    }
                  }}
                  className="group mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                    borderColor: active ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {t.title}
                    </div>
                    <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      Lead: {t.leadHarness}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void apiRequest(`/api/v1/orca/teams/${encodeURIComponent(t.id)}`, { method: 'DELETE' }).then(
                        () => void refresh(),
                      );
                    }}
                    className="rounded p-1 text-[var(--mo-fg-muted)] opacity-0 transition-opacity hover:bg-red-500/10 hover:text-red-500 group-hover:opacity-100"
                    aria-label={`Delete ${t.title}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Right Workspace Panel */}
          <div
            className="space-y-4 rounded-2xl border p-4"
            style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
          >
            {detail && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {detail.team.title}
                      </h2>
                      <UiStatusBadge
                        active={pendingGatesCount === 0 && attentionCount === 0}
                        label={
                          pendingGatesCount > 0
                            ? `${pendingGatesCount} ${isZh ? '待审批闸门' : 'Pending Gates'}`
                            : attentionCount > 0
                              ? `${attentionCount} ${isZh ? '待确认' : 'Needs Attention'}`
                              : runningCount > 0
                                ? `${runningCount} Running`
                                : isZh
                                  ? '团队就绪'
                                  : 'Inbox Clear'
                        }
                      />
                    </div>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      Lead: {detail.team.leadHarness} · Workers: {detail.workers.length} · MCP: 5 orca_* tools
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onOpenSession && detail.team.sessionId && (
                      <button
                        type="button"
                        onClick={() => onOpenSession(detail.team.sessionId)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                      >
                        <MessageSquare className="h-3 w-3" />
                        <span>{isZh ? '关联对话' : 'Chat'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="orca-open-spawn-btn"
                      onClick={() => setSpawnOpen(true)}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <UserPlus className="h-3 w-3" />
                      <span>{isZh ? '添加 Worker' : 'Spawn Worker'}</span>
                    </button>
                  </div>
                </div>

                {/* Lead Mission Bar */}
                {detail.workers.length > 0 && (
                  <div
                    className="space-y-2 rounded-xl border p-3"
                    style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { id: 'auto_plan', labelZh: '按角色分工', labelEn: 'Lead Auto-Plan + Synthesis' },
                            { id: 'broadcast', labelZh: '发送相同任务', labelEn: 'Broadcast All' },
                          ] as const
                        ).map((modeOpt) => {
                          const active = missionMode === modeOpt.id;
                          return (
                            <button
                              key={modeOpt.id}
                              type="button"
                              onClick={() => setMissionMode(modeOpt.id)}
                              className="cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors"
                              style={{
                                backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-pill-bg)',
                                borderColor: active ? 'var(--mo-send-bg)' : 'transparent',
                                color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                              }}
                            >
                              {isZh ? modeOpt.labelZh : modeOpt.labelEn}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        data-testid="orca-synthesize-btn"
                        disabled={synthesizing}
                        onClick={() => void handleSynthesizeTeam()}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium disabled:opacity-45"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>{synthesizing ? (isZh ? '汇总中...' : 'Synthesizing...') : isZh ? '汇总已有报告' : 'Synthesize'}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <UiInput
                        value={missionPrompt}
                        onChange={(e) => setMissionPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && missionPrompt.trim()) {
                            e.preventDefault();
                            void handleRunMission();
                          }
                        }}
                        placeholder={
                          missionMode === 'auto_plan'
                            ? isZh
                              ? '写下目标和验收要求。点击「拆解并执行」后，成员会立即开始工作。'
                              : 'Describe the mission — Lead splits per role and synthesizes results...'
                            : isZh
                              ? '每位成员都会收到这条指令。适合让多人独立审查同一份材料。'
                              : 'Broadcast mission to all workers...'
                        }
                        className="min-w-[220px] flex-1"
                      />
                      {runningCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => Object.values(workerAbortRefs.current).forEach((c) => c.abort())}
                          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-red-500 px-3.5 text-xs font-medium text-white"
                        >
                          <Square className="h-3 w-3 fill-current" />
                          <span>{isZh ? '全部停止' : 'Stop All'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!missionPrompt.trim()}
                          onClick={() => void handleRunMission()}
                          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
                          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                        >
                          <Zap className="h-3.5 w-3.5" />
                          <span>{missionMode === 'auto_plan' ? (isZh ? '拆解并执行' : 'Plan & Run') : isZh ? '并行广播' : 'Broadcast'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Worker Cards */}
                <div className="space-y-2.5">
                  {detail.workers.length === 0 ? (
                    <div
                      className="rounded-xl border border-dashed p-6 text-center text-xs"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                    >
                      {isZh
                        ? '尚未添加 Worker，点击右上角「添加 Worker」（或从已有伙伴一键导入）。'
                        : 'No workers spawned yet. Click "Spawn Worker" above.'}
                    </div>
                  ) : (
                    detail.workers.map((w) => (
                      <OrcaWorkerCard
                        key={w.id}
                        worker={w}
                        isZh={isZh}
                        liveStream={liveStreams[w.id]}
                        taskDraft={workerTasks[w.id] ?? ''}
                        reportDraft={reportDrafts[w.id] ?? ''}
                        onTaskDraftChange={(val) => setWorkerTasks((prev) => ({ ...prev, [w.id]: val }))}
                        onReportDraftChange={(val) => setReportDrafts((prev) => ({ ...prev, [w.id]: val }))}
                        onRunWorker={() => void handleRunSingleWorker(w)}
                        onStopWorker={() => workerAbortRefs.current[w.id]?.abort()}
                        onSubmitManualReport={() => {
                          if (!selectedTeamId) return;
                          const text = (reportDrafts[w.id] ?? '').trim() || 'Worker milestone report';
                          void apiRequest(
                            `/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/workers/${encodeURIComponent(w.id)}/report`,
                            { method: 'POST', body: JSON.stringify({ status: 'done', reportText: text }) },
                          ).then(() => {
                            setReportDrafts((prev) => ({ ...prev, [w.id]: '' }));
                            return loadDetail(selectedTeamId);
                          });
                        }}
                        onIsolateWorktree={() => void handleIsolateWorkerWorktree(w)}
                        onInspectDiff={() => void handleInspectDiff(w)}
                        onMergeWorktree={() => void handleMergeWorktree(w)}
                        onAcknowledge={() => {
                          if (!selectedTeamId) return;
                          void apiRequest(
                            `/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/workers/${encodeURIComponent(w.id)}/ack`,
                            { method: 'POST' },
                          ).then(() => loadDetail(selectedTeamId));
                        }}
                        onRemoveWorker={() => {
                          if (!selectedTeamId) return;
                          void apiRequest(
                            `/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/workers/${encodeURIComponent(w.id)}`,
                            { method: 'DELETE' },
                          ).then(() => loadDetail(selectedTeamId));
                        }}
                      />
                    ))
                  )}
                </div>

                {/* Team Timeline, Gates & Lead Synthesis */}
                <OrcaTimelinePanel
                  messages={detail.messages ?? []}
                  lastSynthesis={detail.lastSynthesis ?? detail.team.lastSynthesis}
                  isZh={isZh}
                  onCopySynthesis={(text) => void copyTextToClipboard(text)}
                  onPostMessage={async (kind, content) => {
                    if (!selectedTeamId) return;
                    await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/messages`, {
                      method: 'POST',
                      body: JSON.stringify({
                        senderName: isZh ? '人类协调员' : 'Coordinator',
                        kind,
                        content,
                      }),
                    });
                    await loadDetail(selectedTeamId);
                  }}
                  onResolveGate={async (messageId, approved) => {
                    if (!selectedTeamId) return;
                    await apiRequest(
                      `/api/v1/orca/teams/${encodeURIComponent(selectedTeamId)}/gates/${encodeURIComponent(messageId)}/resolve`,
                      {
                        method: 'POST',
                        body: JSON.stringify({ approved }),
                      },
                    );
                    await loadDetail(selectedTeamId);
                    setNotice(
                      approved
                        ? isZh
                          ? '审批闸门已批准放行'
                          : 'Gate approved'
                        : isZh
                          ? '审批闸门已驳回'
                          : 'Gate rejected',
                    );
                  }}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* Create Team Modal */}
      <UiModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={isZh ? '创建 Orca 协同团队' : 'Create Orca Team'}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              data-testid="orca-create-submit-btn"
              onClick={() => void handleCreateTeam()}
              className="h-8 cursor-pointer rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {isZh ? '创建' : 'Create'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <UiInput
            value={teamTitle}
            onChange={(e) => setTeamTitle(e.target.value)}
            placeholder={isZh ? '团队名称（如：Auth Refactor Squad）' : 'Team title'}
          />
          <UiSelect
            variant="field"
            ariaLabel="Lead Harness"
            value={teamLeadHarness}
            onChange={setTeamLeadHarness}
            options={HARNESS_OPTIONS.map((h) => ({ value: h, label: `Lead: ${h}` }))}
          />
          <UiInput
            value={teamSessionId}
            onChange={(e) => setTeamSessionId(e.target.value)}
            placeholder="Session ID (optional)"
          />
        </div>
      </UiModal>

      {/* Spawn Worker Modal */}
      <UiModal
        open={spawnOpen}
        onClose={() => setSpawnOpen(false)}
        title={isZh ? '添加 Orca Worker' : 'Spawn Orca Worker'}
        subtitle={
          isZh
            ? '可直接填写配置，或一键从已有「伙伴」导入角色设定、引擎与工作区。'
            : 'Configure role, harness & permission policy, or import from an existing Companion.'
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setSpawnOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              data-testid="orca-spawn-submit-btn"
              disabled={!workerName.trim()}
              onClick={() => void handleSpawnWorker()}
              className="h-8 cursor-pointer rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {isZh ? '确认加入团队' : 'Spawn Worker'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {companions.length > 0 && (
            <label className="block space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {isZh ? '从已有伙伴导入（可选）' : 'Import from Companion (optional)'}
              </span>
              <UiSelect
                variant="field"
                ariaLabel="Import Companion"
                value={selectedCompanionId}
                onChange={handlePickCompanion}
                options={[
                  { value: '', label: isZh ? '自定义新 Worker...' : 'Custom Worker...' },
                  ...companions.map((b) => ({
                    value: b.id,
                    label: `${b.name} (${b.defaultHarness})`,
                  })),
                ]}
              />
            </label>
          )}
          <div className="grid gap-2.5 sm:grid-cols-2">
            <UiInput
              value={workerName}
              onChange={(e) => setWorkerName(e.target.value)}
              placeholder={isZh ? 'Worker 代号（如 rust-fixer）' : 'Worker name'}
            />
            <UiSelect
              variant="field"
              ariaLabel="Worker Role"
              value={workerRole}
              onChange={(r) => {
                setWorkerRole(r);
                setWorkerPermission(defaultPermissionForRole(r));
              }}
              options={[
                { value: 'implementer', label: 'implementer (实现开发)' },
                { value: 'reviewer', label: 'reviewer (代码审查)' },
                { value: 'architect', label: 'architect (架构设计)' },
                { value: 'researcher', label: 'researcher (调研分析)' },
              ]}
            />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <UiSelect
              variant="field"
              ariaLabel="Worker Harness"
              value={workerHarness}
              onChange={setWorkerHarness}
              options={HARNESS_OPTIONS.map((h) => ({ value: h, label: h }))}
            />
            <UiInput
              value={workerModel}
              onChange={(e) => setWorkerModel(e.target.value)}
              placeholder={isZh ? '指定模型（可选）' : 'Model ID (optional)'}
            />
          </div>
          <div className="space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '权限策略' : 'Permission Policy'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'default', label: isZh ? '标准审批 (default)' : 'default' },
                  { id: 'plan', label: isZh ? '只读规划 (plan)' : 'plan (read-only)' },
                  { id: 'acceptEdits', label: isZh ? '自动编辑 (acceptEdits)' : 'acceptEdits' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setWorkerPermission(opt.id)}
                  className="cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium"
                  style={{
                    backgroundColor: workerPermission === opt.id ? 'var(--mo-send-bg)' : 'var(--mo-pill-bg)',
                    borderColor: workerPermission === opt.id ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                    color: workerPermission === opt.id ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <UiInput
              value={workerWorktree}
              onChange={(e) => setWorkerWorktree(e.target.value)}
              placeholder={isZh ? 'Worktree 路径（可选）' : 'Worktree path (optional)'}
            />
            {devices.length > 0 && (
              <UiSelect
                variant="field"
                ariaLabel="Remote Device"
                value={workerHostDeviceId}
                onChange={setWorkerHostDeviceId}
                options={[
                  { value: '', label: isZh ? '本机执行' : 'Local Host' },
                  ...devices.map((d) => ({ value: d.id, label: `${d.name} (${d.platform})` })),
                ]}
              />
            )}
          </div>
        </div>
      </UiModal>

      {/* Worktree Diff & Merge Modal */}
      <UiModal
        open={Boolean(diffModal)}
        onClose={() => setDiffModal(null)}
        size="lg"
        title={
          diffModal
            ? `${isZh ? '未暂存差异' : 'Unstaged changes'} · ${diffModal.worker.name}`
            : ''
        }
        subtitle={diffModal?.worker.worktreePath ?? undefined}
        footer={
          diffModal && (
            <>
              <button
                type="button"
                onClick={() => setDiffModal(null)}
                className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {isZh ? '关闭' : 'Close'}
              </button>
              <button
                type="button"
                disabled={diffModal.merging}
                onClick={() => void handleMergeWorktree(diffModal.worker)}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-50"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <GitMerge className="h-3.5 w-3.5" />
                <span>
                  {diffModal.merging
                    ? isZh
                      ? '正在合并...'
                      : 'Merging...'
                    : isZh
                      ? '合并并清理'
                      : 'Merge & Cleanup'}
                </span>
              </button>
            </>
          )
        }
      >
        <p className="mb-3 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
          {isZh
            ? '这里仅显示未暂存差异。合并会提交工作树中的待提交改动，包括未忽略的新文件，合入原仓库当前分支后清理工作树。'
            : 'Only unstaged changes are shown. Merge commits pending changes, including new non-ignored files, merges into the original checkout’s active branch and cleans up the worktree.'}
        </p>
        {diffModal && (
          <div
            className="max-h-[420px] overflow-auto rounded-xl border p-3 font-mono text-[11px] leading-relaxed"
            style={{ backgroundColor: 'var(--mo-code-bg)', borderColor: 'var(--mo-border-default)' }}
          >
            {diffModal.loading ? (
              <span style={{ color: 'var(--mo-fg-muted)' }}>{isZh ? '正在读取 Diff...' : 'Loading diff...'}</span>
            ) : (
              diffModal.diffText.split('\n').map((line, i) => (
                <div
                  key={i}
                  className={
                    line.startsWith('+') && !line.startsWith('+++')
                      ? 'text-emerald-500'
                      : line.startsWith('-') && !line.startsWith('---')
                        ? 'text-red-500'
                        : ''
                  }
                >
                  {line || ' '}
                </div>
              ))
            )}
          </div>
        )}
      </UiModal>

      {/* Saved Presets Modal */}
      <UiModal
        open={presetsOpen}
        onClose={() => setPresetsOpen(false)}
        size="lg"
        title={isZh ? '团队拓扑预设' : 'Saved Team Presets'}
      >
        <div className="space-y-4 text-xs">
          <div className="space-y-2">
            {savedTeams.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-xl border p-2.5"
                style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
              >
                <span className="font-medium">{p.name}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void apiRequest('/api/v1/orca/saved-teams/' + encodeURIComponent(p.id) + '/launch', {
                        method: 'POST',
                        body: JSON.stringify({}),
                      }).then(() => {
                        setPresetsOpen(false);
                        return refresh();
                      })
                    }
                    className="h-7 cursor-pointer rounded-full px-3 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                  >
                    {isZh ? '一键拉起' : 'Launch'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void apiRequest(`/api/v1/orca/saved-teams/${encodeURIComponent(p.id)}`, { method: 'DELETE' }).then(
                        () => void refresh(),
                      )
                    }
                    className="rounded p-1 text-[var(--mo-fg-muted)] hover:bg-red-500/10 hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
            <UiInput
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder={isZh ? '新预设名称' : 'Preset name'}
            />
            <UiTextarea
              rows={5}
              value={presetTopology}
              onChange={(e) => setPresetTopology(e.target.value)}
              className="font-mono text-[11px]"
            />
            <button
              type="button"
              onClick={() => {
                if (!presetName.trim()) return;
                void apiRequest('/api/v1/orca/saved-teams', {
                  method: 'POST',
                  body: JSON.stringify({ name: presetName.trim(), topologyJson: presetTopology }),
                }).then(() => {
                  setPresetName('');
                  return refresh();
                });
              }}
              className="h-8 cursor-pointer rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {isZh ? '保存预设' : 'Save Preset'}
            </button>
          </div>
        </div>
      </UiModal>
    </div>
  );
}
