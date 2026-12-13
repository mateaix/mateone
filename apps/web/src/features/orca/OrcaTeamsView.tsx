import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderGit2,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';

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

const HARNESS_OPTIONS = ['claude-code', 'codex', 'pi', 'agentscope', 'opencode', 'mateone'];

export function OrcaTeamsView() {
  const { t } = useI18n();
  const [teams, setTeams] = useState<OrcaTeam[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrcaTeamDetailView | null>(null);
  const [savedTeams, setSavedTeams] = useState<OrcaSavedTeam[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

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
        selectedTeamId && teamList.some((t) => t.id === selectedTeamId)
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
    setSelectedTeamId(created.id);
    setNotice(`Created Orca team "${created.title}".`);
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
    setNotice('Saved Orca team preset.');
    await refresh();
  };

  const handleLaunchPreset = async (presetId: string) => {
    const launched = await apiRequest<OrcaTeamDetailView>(`/api/v1/orca/saved-teams/${presetId}/launch`, {
      method: 'POST',
      body: JSON.stringify({ sessionId: teamSessionId.trim() || undefined }),
    });
    setSelectedTeamId(launched.team.id);
    setDetail(launched);
    setNotice(`Launched mixed-harness team "${launched.team.title}" (${launched.workers.length} workers).`);
    await refresh();
  };

  const handleDeletePreset = async (presetId: string) => {
    await apiRequest(`/api/v1/orca/saved-teams/${presetId}`, { method: 'DELETE' });
    await refresh();
  };

  const attentionCount = detail?.workers.filter((w) => w.needsAttention).length ?? 0;

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <Users className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
            {t('view.orca.title')}
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--mo-fg-muted)' }}>
            Lead decomposition, isolated git worktree workers, single-source-of-truth attention inbox, and mixed-harness presets.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {t('common.refresh')}
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-4 py-2 text-xs text-blue-300">
          {notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left column: Create Team + Team Roster */}
        <div className="space-y-4">
          <section
            className="rounded-xl border p-4 space-y-3"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              New Orca Team
            </h2>
            <input
              value={teamTitle}
              onChange={(e) => setTeamTitle(e.target.value)}
              placeholder="Team title (e.g. PR Audit & Fix)"
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={teamLeadHarness}
                onChange={(e) => setTeamLeadHarness(e.target.value)}
                className="rounded-lg border px-2.5 py-2 text-xs bg-transparent"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {HARNESS_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    Lead: {h}
                  </option>
                ))}
              </select>
              <input
                value={teamSessionId}
                onChange={(e) => setTeamSessionId(e.target.value)}
                placeholder="Session ID"
                className="rounded-lg border px-2.5 py-2 text-xs bg-transparent"
                style={{ borderColor: 'var(--mo-border-default)' }}
              />
            </div>
            <button
              type="button"
              onClick={() => void handleCreateTeam()}
              className="w-full inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Create Team
            </button>
          </section>

          <section
            className="rounded-xl border p-4 space-y-2"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              Active Teams ({teams.length})
            </h2>
            {teams.length === 0 ? (
              <p className="text-xs py-4 text-center" style={{ color: 'var(--mo-fg-muted)' }}>
                No Orca teams yet.
              </p>
            ) : (
              <div className="space-y-2">
                {teams.map((t) => {
                  const active = t.id === selectedTeamId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedTeamId(t.id);
                        void loadDetail(t.id);
                      }}
                      className="w-full text-left cursor-pointer rounded-lg border p-3 transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                        borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium truncate">{t.title}</span>
                        <span className="text-[10px] rounded px-1.5 py-0.5 border" style={{ borderColor: 'var(--mo-border-default)' }}>
                          {t.leadHarness}
                        </span>
                      </div>
                      <div className="text-[11px] mt-1" style={{ color: 'var(--mo-fg-muted)' }}>
                        Session: {t.sessionId} · {t.status}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Middle + Right: Selected Team Workers, Attention Inbox & Saved Presets */}
        <div className="lg:col-span-2 space-y-4">
          {detail ? (
            <section
              className="rounded-xl border p-4 space-y-4"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">{detail.team.title}</h2>
                  <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    Lead Harness: {detail.team.leadHarness} · Workers: {detail.workers.length}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                    attentionCount > 0 ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'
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

              {/* Spawn Worker */}
              <div className="grid gap-2 sm:grid-cols-5 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
                <input
                  value={workerName}
                  onChange={(e) => setWorkerName(e.target.value)}
                  placeholder="Worker name"
                  className="rounded-lg border px-2.5 py-1.5 text-xs bg-transparent"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                />
                <select
                  value={workerRole}
                  onChange={(e) => setWorkerRole(e.target.value)}
                  className="rounded-lg border px-2.5 py-1.5 text-xs bg-transparent"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <option value="implementer">implementer</option>
                  <option value="reviewer">reviewer</option>
                  <option value="researcher">researcher</option>
                  <option value="architect">architect</option>
                </select>
                <select
                  value={workerHarness}
                  onChange={(e) => setWorkerHarness(e.target.value)}
                  className="rounded-lg border px-2.5 py-1.5 text-xs bg-transparent"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  {HARNESS_OPTIONS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <input
                  value={workerWorktree}
                  onChange={(e) => setWorkerWorktree(e.target.value)}
                  placeholder="Worktree path (optional)"
                  className="rounded-lg border px-2.5 py-1.5 text-xs bg-transparent"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                />
                <button
                  type="button"
                  onClick={() => void handleSpawnWorker()}
                  className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Spawn
                </button>
              </div>

              {/* Worker List */}
              <div className="space-y-2">
                {detail.workers.map((w) => (
                  <div
                    key={w.id}
                    className="rounded-lg border p-3 space-y-2"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      borderColor: w.needsAttention ? '#f59e0b' : 'var(--mo-border-default)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold">{w.name}</span>
                        <span className="text-[10px] rounded px-1.5 py-0.5 border" style={{ borderColor: 'var(--mo-border-default)' }}>
                          {w.role}
                        </span>
                        <span className="text-[10px] rounded px-1.5 py-0.5 bg-blue-500/15 text-blue-300">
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
                        <span className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--mo-fg-muted)' }}>
                          {w.status}
                        </span>
                        {w.needsAttention && (
                          <button
                            type="button"
                            onClick={() => void handleAcknowledge(w.id)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/30"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Acknowledge
                          </button>
                        )}
                      </div>
                    </div>

                    {w.lastReportText && (
                      <div className="rounded px-2.5 py-1.5 text-xs" style={{ backgroundColor: 'var(--mo-bg-surface)' }}>
                        {w.lastReportText}
                      </div>
                    )}

                    <div className="flex gap-2">
                      <input
                        value={reportDrafts[w.id] ?? ''}
                        onChange={(e) => setReportDrafts((prev) => ({ ...prev, [w.id]: e.target.value }))}
                        placeholder="Dispatch worker report (marks attention until acknowledged)..."
                        className="flex-1 rounded border px-2.5 py-1 text-xs bg-transparent"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                      />
                      <button
                        type="button"
                        onClick={() => void handleSubmitReport(w.id)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded border px-2.5 py-1 text-xs"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                      >
                        <Send className="h-3 w-3" />
                        Report
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section
              className="rounded-xl border p-8 text-center text-xs"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              Create an Orca team or launch a saved preset below to inspect workers and attention status.
            </section>
          )}

          {/* Saved Team Presets */}
          <section
            className="rounded-xl border p-4 space-y-3"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--mo-fg-muted)' }}>
              <Layers className="h-3.5 w-3.5" />
              Saved Mixed-Harness Presets ({savedTeams.length})
            </h2>

            <div className="grid gap-2 sm:grid-cols-2">
              {savedTeams.map((preset) => (
                <div
                  key={preset.id}
                  className="rounded-lg border p-3 flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{preset.name}</div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--mo-fg-muted)' }}>
                      {preset.topologyJson}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleLaunchPreset(preset.id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 text-xs text-white"
                      style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                    >
                      <Play className="h-3 w-3" />
                      Launch
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePreset(preset.id)}
                      className="cursor-pointer rounded border p-1 text-red-400"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                      aria-label="Delete preset"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid gap-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="flex gap-2">
                <input
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Preset name (e.g. Claude+Codex+AgentScope)"
                  className="flex-1 rounded-lg border px-3 py-1.5 text-xs bg-transparent"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                />
                <button
                  type="button"
                  onClick={() => void handleSavePreset()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save Preset
                </button>
              </div>
              <textarea
                rows={4}
                value={presetTopology}
                onChange={(e) => setPresetTopology(e.target.value)}
                className="w-full rounded-lg border p-2.5 font-mono text-[11px] bg-transparent"
                style={{ borderColor: 'var(--mo-border-default)' }}
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
