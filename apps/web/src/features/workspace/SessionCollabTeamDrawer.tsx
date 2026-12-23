import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ExternalLink,
  GitBranch,
  GripVertical,
  History,
  LayoutList,
  Plus,
  Send,
  Server,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { UiInput, UiSelect } from '../../components/ui';
import { useI18n } from '../../i18n';
import { apiRequest } from '../../lib/api';
import {
  collabHubApi,
  type CollabHostTarget,
  type CollabSettings,
  type SessionCollabState,
} from '../../lib/collabHubApi';
import { cleanupWorktreeSafe, isolateSessionWorktree } from '../../lib/engineeringApi';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import { buildReadyHarnessOptions, pickDefaultReadyHarness } from '../models/cliReadiness';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import type { OrcaTeam, OrcaTeamDetailView, OrcaWorkerView } from '../orca/orcaTypes';
import { runSingleEnginePrompt } from '../orca/orcaWorkerExecutor';
import type { DiscoveredLocalModel } from './workspaceTypes';

const WORKER_ORDER_STORAGE_KEY = 'mateone.orca.workerOrder.v1';

function readSavedWorkerOrder(sessionId: string): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(WORKER_ORDER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const list = parsed?.[sessionId];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeSavedWorkerOrder(sessionId: string, ids: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(WORKER_ORDER_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
    const next = { ...(parsed && typeof parsed === 'object' ? parsed : {}), [sessionId]: ids };
    localStorage.setItem(WORKER_ORDER_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function SessionCollabTeamDrawer({
  open,
  sessionId,
  sessionTitle,
  workspaceRoot,
  cliHarnesses,
  cliPrefsMap,
  localModels,
  onOpenOrcaTeam,
  onClose,
}: {
  open: boolean;
  isZh?: boolean;
  sessionId: string | null;
  sessionTitle: string | null;
  workspaceRoot: string;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  onOpenOrcaTeam?: (params: { teamId?: string; newTitle?: string; sessionId?: string | null }) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const preferZh = locale.startsWith('zh');
  const [tab, setTab] = useState<'workers' | 'transcripts' | 'hosts'>('workers');
  const [layoutMode, setLayoutMode] = useState<'tabs' | 'dropdown'>('tabs');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [settings, setSettings] = useState<CollabSettings>({
    softLimit: 5,
    hardLimit: 8,
    idleReleaseMinutes: 0,
    defaultPermissionMode: 'auto_review',
    allowRemoteHosts: true,
  });
  const [hosts, setHosts] = useState<CollabHostTarget[]>([]);
  const [collabState, setCollabState] = useState<SessionCollabState | null>(null);
  const [teamDetail, setTeamDetail] = useState<OrcaTeamDetailView | null>(null);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>('');
  const [spawnName, setSpawnName] = useState('');
  const [spawnHarness, setSpawnHarness] = useState('codex');
  const [spawnHostId, setSpawnHostId] = useState('local');
  const [spawnPerm, setSpawnPerm] = useState<'default' | 'plan' | 'acceptEdits'>('acceptEdits');
  const [spawnWorktree, setSpawnWorktree] = useState(true);
  const [workerDraft, setWorkerDraft] = useState('');
  const [newHostLabel, setNewHostLabel] = useState('');
  const [newHostAddr, setNewHostAddr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);
  const [workerOrder, setWorkerOrder] = useState<string[]>(() =>
    readSavedWorkerOrder(sessionId || 'draft-session'),
  );
  const [draggingWorkerId, setDraggingWorkerId] = useState<string | null>(null);

  const readyHarnessOptions = useMemo(
    () =>
      buildReadyHarnessOptions(cliHarnesses, cliPrefsMap, {
        ready: t('cli.status.ready'),
        authNeeded: t('cli.status.authNeeded'),
        notInstalled: t('cli.status.notInstalled'),
      }),
    [cliHarnesses, cliPrefsMap, t],
  );

  useEffect(() => {
    if (cliHarnesses.length > 0) {
      setSpawnHarness(pickDefaultReadyHarness(cliHarnesses, cliPrefsMap, 'codex'));
    }
  }, [cliHarnesses, cliPrefsMap]);

  const effectiveSessionId = sessionId || 'draft-session';

  useEffect(() => {
    setWorkerOrder(readSavedWorkerOrder(effectiveSessionId));
    setCleanupNotice(null);
  }, [effectiveSessionId]);

  const loadAll = useCallback(async () => {
    try {
      const [cfg, hostList, sc] = await Promise.all([
        collabHubApi.getCollabSettings(),
        collabHubApi.listHosts(),
        collabHubApi.getSessionCollab(effectiveSessionId),
      ]);
      setSettings(cfg);
      setHosts(hostList);
      setCollabState(sc);
      if (sc.teamId) {
        try {
          const td = await apiRequest<OrcaTeamDetailView>(
            `/api/v1/orca/teams/${encodeURIComponent(sc.teamId)}`,
          );
          setTeamDetail(td);
          if (!selectedWorkerId && td.workers.length > 0) {
            setSelectedWorkerId(td.workers[0].id);
          }
        } catch {
          setTeamDetail(null);
        }
      } else {
        setTeamDetail(null);
      }
    } catch {
      // ignore offline
    }
  }, [effectiveSessionId, selectedWorkerId]);

  useEffect(() => {
    if (open) void loadAll();
  }, [open, loadAll]);

  const workers: OrcaWorkerView[] = useMemo(() => {
    const raw = teamDetail?.workers ?? [];
    if (workerOrder.length === 0 || raw.length <= 1) return raw;
    const rank = new Map(workerOrder.map((id, idx) => [id, idx]));
    return [...raw].sort((a, b) => {
      const ra = rank.get(a.id);
      const rb = rank.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    });
  }, [teamDetail, workerOrder]);

  if (!open) return null;

  const activeWorker = workers.find((w) => w.id === selectedWorkerId) ?? workers[0] ?? null;

  const handleReorderWorkers = (sourceId: string, targetId: string) => {
    if (!sourceId || sourceId === targetId) return;
    const ids = workers.map((w) => w.id);
    const fromIdx = ids.indexOf(sourceId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const copy = [...ids];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    setWorkerOrder(copy);
    writeSavedWorkerOrder(effectiveSessionId, copy);
  };
  const overSoftLimit = workers.length >= settings.softLimit;
  const atHardLimit = workers.length >= settings.hardLimit;

  const handleSpawnWorker = async () => {
    if (atHardLimit) return;
    setBusy(true);
    setError(null);
    try {
      let tid = collabState?.teamId;
      if (!tid) {
        const created = await apiRequest<OrcaTeam>('/api/v1/orca/teams', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sessionId || undefined,
            title: sessionTitle || t('collab.teamDefaultTitle'),
            leadHarness: pickDefaultReadyHarness(cliHarnesses, cliPrefsMap, 'codex'),
          }),
        });
        tid = created.id;
        await collabHubApi.setSessionTeam(effectiveSessionId, tid ?? null);
      }
      const roleLabel = spawnName.trim() || `worker-${workers.length + 1}`;
      const chosenHost = hosts.find((h) => h.id === spawnHostId);
      let worktreePath: string | undefined;
      if (spawnWorktree && spawnHostId === 'local') {
        try {
          const wt = await isolateSessionWorktree(
            workspaceRoot || '.',
            `collab-${roleLabel.toLowerCase().replace(/[^a-z0-9-_]+/g, '-')}`,
          );
          worktreePath = wt.path;
        } catch {
          worktreePath = workspaceRoot || '.';
        }
      } else if (chosenHost && chosenHost.kind !== 'local') {
        worktreePath = chosenHost.workspaceRoot || workspaceRoot;
      }

      const w = await apiRequest<OrcaWorkerView>(
        `/api/v1/orca/teams/${encodeURIComponent(tid!)}/workers`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: roleLabel,
            role: roleLabel,
            harnessKind: spawnHarness,
            permissionMode: spawnPerm,
            worktreePath,
            hostDeviceId: spawnHostId,
          }),
        },
      );
      setSpawnName('');
      setSelectedWorkerId(w.id);
      await collabHubApi.recordTranscript(effectiveSessionId, {
        workerId: w.id,
        workerName: w.name,
        title: t('collab.workerSpawnedTitle'),
        content: `Host: ${chosenHost?.id === 'local' ? t('collab.thisComputerLocal') : chosenHost?.label ?? spawnHostId} · Harness: ${spawnHarness} · Perm: ${spawnPerm}`,
        observedEpoch: collabState?.rewindFenceEpoch ?? 0,
      });
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('collab.spawnFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleMessageWorker = async () => {
    if (!activeWorker || !workerDraft.trim()) return;
    const text = workerDraft.trim();
    setWorkerDraft('');
    setBusy(true);
    try {
      await collabHubApi.appendWorkerChat(effectiveSessionId, {
        workerId: activeWorker.id,
        sender: 'user',
        content: text,
      });
      const turnEpoch = collabState?.rewindFenceEpoch ?? 0;
      const ac = new AbortController();
      const res = await runSingleEnginePrompt({
        preferredHarness: activeWorker.harnessKind,
        preferredModel: activeWorker.modelId,
        cwd: activeWorker.worktreePath || workspaceRoot || '.',
        permissionMode: (activeWorker.permissionMode as 'default' | 'plan' | 'acceptEdits') || 'default',
        systemPrompt: `You are Worker "${activeWorker.name}" (${activeWorker.role}) assisting inside session "${sessionTitle ?? effectiveSessionId}". Respond concisely with actionable findings.`,
        userPrompt: text,
        cliHarnesses,
        cliPrefsMap,
        localModels,
        isZh: preferZh,
        signal: ac.signal,
      });
      await collabHubApi.appendWorkerChat(effectiveSessionId, {
        workerId: activeWorker.id,
        sender: activeWorker.name,
        content: res.text,
      });
      await collabHubApi.recordTranscript(effectiveSessionId, {
        workerId: activeWorker.id,
        workerName: activeWorker.name,
        title: text.slice(0, 48),
        content: res.text,
        toolSummary: res.engine,
        observedEpoch: turnEpoch,
      });
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Worker turn failed');
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveWorker = async (workerId: string) => {
    if (!teamDetail) return;
    const target = workers.find((w) => w.id === workerId);
    await apiRequest(
      `/api/v1/orca/teams/${encodeURIComponent(teamDetail.team.id)}/workers/${encodeURIComponent(workerId)}`,
      { method: 'DELETE' },
    );
    if (target?.worktreePath && workspaceRoot) {
      try {
        const res = await cleanupWorktreeSafe(workspaceRoot, target.worktreePath, false);
        setCleanupNotice(
          res.cleaned
            ? t('collab.worktreeCleanedNote', { count: 1 })
            : res.reason === 'dirty_kept'
              ? t('collab.worktreeDirtyKeptNote', { count: 1 })
              : null,
        );
      } catch {
        // non-fatal cleanup failure
      }
    }
    await loadAll();
  };

  const handleEndCollaboration = async () => {
    const wtPaths = workers
      .map((w) => w.worktreePath)
      .filter((p): p is string => Boolean(p && p.trim()));
    if (teamDetail) {
      await apiRequest(`/api/v1/orca/teams/${encodeURIComponent(teamDetail.team.id)}`, {
        method: 'DELETE',
      }).catch(() => {});
    }
    await collabHubApi.setSessionTeam(effectiveSessionId, null);
    if (wtPaths.length > 0 && workspaceRoot) {
      let cleanedCount = 0;
      let dirtyKeptCount = 0;
      for (const wt of wtPaths) {
        try {
          const res = await cleanupWorktreeSafe(workspaceRoot, wt, false);
          if (res.cleaned) cleanedCount += 1;
          else if (res.reason === 'dirty_kept') dirtyKeptCount += 1;
        } catch {
          // ignore
        }
      }
      if (dirtyKeptCount > 0) {
        setCleanupNotice(t('collab.worktreeDirtyKeptNote', { count: dirtyKeptCount }));
      } else if (cleanedCount > 0) {
        setCleanupNotice(t('collab.worktreeCleanedNote', { count: cleanedCount }));
      }
    }
    setConfirmEnd(false);
    setTeamDetail(null);
    await loadAll();
  };

  const handleReleaseIdle = async () => {
    if (!teamDetail) return;
    const cutoff = Date.now() - Math.max(1, settings.idleReleaseMinutes) * 60_000;
    const idleWorkers = workers.filter((w) => {
      const last = collabState?.workerLastActiveMs?.[w.id] ?? w.updatedAt ?? w.createdAt;
      return last < cutoff;
    });
    for (const iw of idleWorkers) {
      await apiRequest(
        `/api/v1/orca/teams/${encodeURIComponent(teamDetail.team.id)}/workers/${encodeURIComponent(iw.id)}`,
        { method: 'DELETE' },
      ).catch(() => {});
    }
    await loadAll();
  };

  const workerMessages = (collabState?.workerMessages ?? []).filter(
    (m) => !activeWorker || m.workerId === activeWorker.id,
  );

  return (
    <aside
      data-testid="session-collab-drawer"
      className="flex h-full w-96 shrink-0 flex-col border-l text-xs"
      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
    >
      <header
        className="flex items-center justify-between gap-2 border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Users className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
          <div className="min-w-0">
            <div className="truncate font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('collab.title')}
            </div>
            <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('collab.subtitle', {
                workers: workers.length,
                hard: settings.hardLimit,
                soft: settings.softLimit,
                epoch: collabState?.rewindFenceEpoch ?? 0,
              })}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {onOpenOrcaTeam && (
            <button
              type="button"
              data-testid="collab-open-orca-btn"
              onClick={() => {
                if (teamDetail?.team.id) {
                  onOpenOrcaTeam({ teamId: teamDetail.team.id });
                } else {
                  onOpenOrcaTeam({
                    newTitle: sessionTitle || undefined,
                    sessionId,
                  });
                }
                onClose();
              }}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[10px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              title={t('collab.openInOrca')}
            >
              <ExternalLink className="h-3 w-3 shrink-0" />
              <span>{t('collab.openInOrca')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
            title={t('collab.limitsPolicyTitle')}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
            aria-label={t('collab.closeTeamAria')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <div className="flex items-center gap-1 border-b px-3 py-1.5" style={{ borderColor: 'var(--mo-border-default)' }}>
        {([
          ['workers', t('collab.tabWorkers'), Users],
          ['transcripts', t('collab.tabTranscript'), History],
          ['hosts', t('collab.tabHosts'), Server],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: tab === id ? 'var(--mo-send-bg)' : 'transparent',
              color: tab === id ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
            }}
          >
            <Icon className="h-3 w-3" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {settingsOpen && (
        <div
          className="space-y-2 border-b p-3 text-[11px]"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-0.5">
              <span style={{ color: 'var(--mo-fg-muted)' }}>{t('collab.softLabel')}</span>
              <UiInput
                type="number"
                min={1}
                max={20}
                value={settings.softLimit}
                onChange={(e) => setSettings({ ...settings, softLimit: Number(e.target.value) || 5 })}
              />
            </label>
            <label className="space-y-0.5">
              <span style={{ color: 'var(--mo-fg-muted)' }}>{t('collab.hardLabel')}</span>
              <UiInput
                type="number"
                min={1}
                max={20}
                value={settings.hardLimit}
                onChange={(e) => setSettings({ ...settings, hardLimit: Number(e.target.value) || 8 })}
              />
            </label>
            <label className="space-y-0.5">
              <span style={{ color: 'var(--mo-fg-muted)' }}>{t('collab.idleLabel')}</span>
              <UiInput
                type="number"
                min={0}
                value={settings.idleReleaseMinutes}
                onChange={(e) =>
                  setSettings({ ...settings, idleReleaseMinutes: Number(e.target.value) || 0 })
                }
              />
            </label>
          </div>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void handleReleaseIdle()}
              className="mo-hover cursor-pointer rounded-lg border px-2 py-1 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {t('collab.releaseIdleNow')}
            </button>
            <button
              type="button"
              onClick={() => void collabHubApi.updateCollabSettings(settings).then(setSettings)}
              className="cursor-pointer rounded-lg px-2.5 py-1 text-[10px] font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {t('collab.savePolicy')}
            </button>
          </div>
        </div>
      )}

      {cleanupNotice && (
        <div className="mx-3 mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-600">
          {cleanupNotice}
        </div>
      )}

      {error && (
        <div className="mx-3 mt-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-500">
          {error}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {tab === 'workers' && (
          <div className="space-y-3">
            {overSoftLimit && (
              <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-500">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {atHardLimit
                    ? t('collab.hardLimitReached', { limit: settings.hardLimit })
                    : t('collab.softLimitExceeded', { limit: settings.softLimit })}
                </span>
              </div>
            )}

            {/* Spawn worker form */}
            <div
              className="space-y-2 rounded-xl border p-2.5"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
            >
              <div className="flex items-center justify-between text-[11px] font-medium">
                <span>{t('collab.bringInWorker')}</span>
                <button
                  type="button"
                  onClick={() => setLayoutMode((m) => (m === 'tabs' ? 'dropdown' : 'tabs'))}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  <LayoutList className="h-3 w-3" />
                  <span>{layoutMode === 'tabs' ? t('collab.layoutTabs') : t('collab.layoutDropdown')}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <UiInput
                  value={spawnName}
                  onChange={(e) => setSpawnName(e.target.value)}
                  placeholder={t('collab.roleNamePlaceholder')}
                />
                <UiSelect
                  variant="field"
                  minMenuWidth={240}
                  value={spawnHarness}
                  onChange={setSpawnHarness}
                  options={readyHarnessOptions}
                />
                <UiSelect
                  variant="field"
                  value={spawnHostId}
                  onChange={setSpawnHostId}
                  options={hosts.map((h) => ({
                    value: h.id,
                    label: h.id === 'local' ? t('collab.thisComputerLocal') : h.label,
                  }))}
                />
                <UiSelect
                  variant="field"
                  value={spawnPerm}
                  onChange={(v) => setSpawnPerm(v as 'default' | 'plan' | 'acceptEdits')}
                  options={[
                    { value: 'acceptEdits', label: t('collab.permAutoEdit') },
                    { value: 'plan', label: t('collab.permPlanOnly') },
                    { value: 'default', label: t('collab.permAsk') },
                  ]}
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                  <input
                    type="checkbox"
                    checked={spawnWorktree}
                    onChange={(e) => setSpawnWorktree(e.target.checked)}
                    className="h-3.5 w-3.5 accent-current"
                  />
                  <GitBranch className="h-3 w-3" />
                  <span>{t('collab.createWorktree')}</span>
                </label>
                <button
                  type="button"
                  data-testid="collab-spawn-worker"
                  disabled={busy || atHardLimit}
                  onClick={() => void handleSpawnWorker()}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium disabled:opacity-45"
                  style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                >
                  <Plus className="h-3 w-3" />
                  <span>{t('collab.spawnWorker')}</span>
                </button>
              </div>
            </div>

            {workers.length > 0 && (
              <>
                {layoutMode === 'tabs' ? (
                  <div className="flex flex-wrap gap-1">
                    {workers.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        draggable={workers.length > 1}
                        onDragStart={() => setDraggingWorkerId(w.id)}
                        onDragOver={(e) => {
                          if (draggingWorkerId && draggingWorkerId !== w.id) e.preventDefault();
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (draggingWorkerId) handleReorderWorkers(draggingWorkerId, w.id);
                          setDraggingWorkerId(null);
                        }}
                        onDragEnd={() => setDraggingWorkerId(null)}
                        title={workers.length > 1 ? t('collab.dragReorderWorker') : w.name}
                        onClick={() => setSelectedWorkerId(w.id)}
                        className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                          draggingWorkerId === w.id ? 'opacity-50' : ''
                        }`}
                        style={{
                          backgroundColor: activeWorker?.id === w.id ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                          color: activeWorker?.id === w.id ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                          borderColor: 'var(--mo-border-default)',
                        }}
                      >
                        {workers.length > 1 && <GripVertical className="h-2.5 w-2.5 opacity-60" />}
                        <span>{w.name}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <UiSelect
                    variant="field"
                    value={activeWorker?.id ?? ''}
                    onChange={setSelectedWorkerId}
                    options={workers.map((w) => ({
                      value: w.id,
                      label: `${w.name} (${w.harnessKind})`,
                    }))}
                  />
                )}

                {activeWorker && (
                  <div
                    className="space-y-2 rounded-xl border p-2.5"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{activeWorker.name}</div>
                        <div className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {activeWorker.harnessKind} · {activeWorker.hostDeviceId || 'local'}
                          {activeWorker.worktreePath ? ` · ${activeWorker.worktreePath}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleArchiveWorker(activeWorker.id)}
                        className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded border px-2 text-[10px] text-red-500"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                      >
                        <Archive className="h-2.5 w-2.5" />
                        <span>{t('collab.archiveWorker')}</span>
                      </button>
                    </div>

                    <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border p-2" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}>
                      {workerMessages.length === 0 ? (
                        <div className="py-3 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('collab.messageWorkerEmpty')}
                        </div>
                      ) : (
                        workerMessages.map((msg) => (
                          <div key={msg.id} className="space-y-0.5 text-[11px]">
                            <div className="font-semibold" style={{ color: msg.sender === 'user' ? 'var(--mo-accent-primary)' : 'var(--mo-fg-primary)' }}>
                              {msg.sender}
                            </div>
                            <div className="whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                              {msg.content}
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="flex gap-1.5">
                      <UiInput
                        value={workerDraft}
                        onChange={(e) => setWorkerDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleMessageWorker();
                          }
                        }}
                        placeholder={t('collab.instructWorkerPlaceholder', { name: activeWorker.name })}
                      />
                      <button
                        type="button"
                        disabled={busy || !workerDraft.trim()}
                        onClick={() => void handleMessageWorker()}
                        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl disabled:opacity-45"
                        style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                      >
                        <Send className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                <div className="pt-1">
                  {!confirmEnd ? (
                    <button
                      type="button"
                      onClick={() => setConfirmEnd(true)}
                      className="mo-hover w-full cursor-pointer rounded-xl border border-red-500/30 py-1.5 text-[11px] font-medium text-red-500"
                    >
                      {t('collab.endCollaboration')}
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleEndCollaboration()}
                        className="flex-1 cursor-pointer rounded-xl bg-red-500 py-1.5 text-[11px] font-medium text-white"
                      >
                        {t('collab.confirmStopAll')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmEnd(false)}
                        className="mo-hover cursor-pointer rounded-xl border px-3 py-1.5 text-[11px]"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                      >
                        {t('collab.cancelEnd')}
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'transcripts' && (
          <div className="space-y-2">
            <div
              className="flex items-center justify-between rounded-xl border px-3 py-2 text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
            >
              <span>
                {t('collab.rewindFenceEpoch')}{' '}
                <strong className="font-mono">v{collabState?.rewindFenceEpoch ?? 0}</strong>
              </span>
              <button
                type="button"
                onClick={() =>
                  void collabHubApi.tripRewindFence(effectiveSessionId).then((next) => setCollabState(next))
                }
                className="mo-hover cursor-pointer rounded-full border px-2.5 py-0.5 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {t('collab.tripFence')}
              </button>
            </div>
            {(collabState?.subagentTranscripts ?? []).length === 0 ? (
              <div className="py-6 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('collab.noTranscripts')}
              </div>
            ) : (
              (collabState?.subagentTranscripts ?? []).map((entry) => (
                <details
                  key={entry.id}
                  className="rounded-xl border p-2.5 text-[11px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                    opacity: entry.fenced ? 0.6 : 1,
                  }}
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-2 font-medium">
                    <span className="truncate">
                      {entry.workerName} · {entry.title}
                    </span>
                    <span
                      className="shrink-0 rounded-full px-1.5 py-0.5 text-[9px]"
                      style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {entry.fenced ? t('collab.fencedTag') : `v${entry.fenceEpoch}`}
                    </span>
                  </summary>
                  <div className="mt-2 whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {entry.content}
                  </div>
                </details>
              ))
            )}
          </div>
        )}

        {tab === 'hosts' && (
          <div className="space-y-2.5">
            <div className="space-y-1.5 rounded-xl border p-2.5" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}>
              <div className="text-[11px] font-medium">{t('collab.addHostTitle')}</div>
              <UiInput
                value={newHostLabel}
                onChange={(e) => setNewHostLabel(e.target.value)}
                placeholder={t('collab.hostLabelPlaceholder')}
              />
              <UiInput
                value={newHostAddr}
                onChange={(e) => setNewHostAddr(e.target.value)}
                placeholder="ssh://dev@10.0.1.25 / ~/Codes/mateone"
                className="font-mono"
              />
              <button
                type="button"
                disabled={!newHostLabel.trim() || !newHostAddr.trim()}
                onClick={() => {
                  void collabHubApi
                    .addHost({ label: newHostLabel.trim(), kind: 'ssh', address: newHostAddr.trim(), workspaceRoot })
                    .then(() => {
                      setNewHostLabel('');
                      setNewHostAddr('');
                      return loadAll();
                    });
                }}
                className="mo-hover inline-flex h-7 w-full cursor-pointer items-center justify-center gap-1 rounded-lg border text-[11px] disabled:opacity-45"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <Sparkles className="h-3 w-3" />
                <span>{t('collab.registerHost')}</span>
              </button>
            </div>

            {hosts.map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
              >
                <div className="min-w-0">
                  <div className="font-medium">
                    {h.id === 'local' ? t('collab.thisComputerLocal') : h.label}
                  </div>
                  <div className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {h.kind} · {h.address}
                  </div>
                </div>
                {h.id !== 'local' && (
                  <button
                    type="button"
                    onClick={() => void collabHubApi.deleteHost(h.id).then(() => loadAll())}
                    className="cursor-pointer p-1 text-red-500"
                    aria-label={t('collab.deleteHostAria')}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
