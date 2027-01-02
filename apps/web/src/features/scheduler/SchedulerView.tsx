import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Timer,
  Trash2,
  Webhook,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { copyTextToClipboard } from '../../lib/clipboard';
import { resolvePublicWebhookUrl } from '../../lib/enterpriseSync';
import { shouldUseLocalWorkspaceStore } from '../../lib/localWorkspaceStore';
import { isStaleRunResponse } from './schedulerRunGuard';
import {
  clearPendingStop,
  isStopPending,
  trackStop,
} from '../workspace/pendingStopTracker';
import { useI18n } from '../../i18n';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSegmentedControl,
} from '../../components/ui';
import {
  AUTOMATION_TEMPLATES,
  describeCron,
  type AutomationTemplate,
} from './schedulerTemplates';
import {
  formatRelativeTime,
  isOneShotScheduleCompleted,
  isScheduleEffectivelyActive,
} from './schedulerCronHumanizer';
import {
  SchedulerCreateModal,
  type SchedulerFormPayload,
} from './SchedulerCreateModal';
import {
  SchedulerRunHistoryList,
  type ScheduleRunItem,
} from './SchedulerRunHistoryList';
import { SchedulerDeleteModal } from './SchedulerDeleteModal';
import { isRunUnread, loadReadRunIds, markRunRead, markRunsRead } from './schedulerRunHelpers';
import { EnterprisePipelinesPanel } from './EnterprisePipelinesPanel';

interface Schedule {
  id: string;
  accountId: string;
  name: string;
  cronExpr: string;
  agentKind: string;
  executionMode: string;
  workspaceKind: string;
  workingDir: string | null;
  promptOrCommand: string;
  webhookToken: string | null;
  status: string;
  consecutiveFailures?: number;
  nextRunAt: number | null;
  lastRunAt?: number | null;
  lastRunStatus?: string | null;
  model?: string | null;
  credentialMode?: string | null;
  permissionMode?: string | null;
  reasoningEffort?: string | null;
  persistentSession?: boolean;
  targetSessionId?: string | null;
  preRunHook?: string | null;
  silentWhenIdle?: boolean;
  useWorktree?: boolean;
  createdAt: number;
  updatedAt: number;
}

interface CapabilityDecision {
  allowed: boolean;
  granted: string[];
  denied: string[];
  reason: string;
}

type StatusFilter = 'all' | 'active' | 'paused';
type ViewTab = 'tasks' | 'history' | 'pipelines';

export function SchedulerView({
  onOpenSession,
  onSessionsMutated,
}: {
  onOpenSession?: (sessionId: string) => void;
  onSessionsMutated?: () => void;
} = {}) {
  const { t, locale } = useI18n();

  const [viewTab, setViewTab] = useState<ViewTab>('tasks');
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const runsRequestSeqRef = useRef(0);
  const [runs, setRuns] = useState<ScheduleRunItem[]>([]);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [allRuns, setAllRuns] = useState<ScheduleRunItem[]>([]);
  const [readRunIds, setReadRunIds] = useState<Set<string>>(() => loadReadRunIds());
  const [capResult, setCapResult] = useState<CapabilityDecision | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningNow, setRunningNow] = useState(false);
  const [pendingToggleIds, setPendingToggleIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // List filters
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & advanced disclosure
  const [createOpen, setCreateOpen] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [openedFromTemplate, setOpenedFromTemplate] = useState(false);
  const [modalInitialValues, setModalInitialValues] =
    useState<Partial<SchedulerFormPayload> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Schedule | null>(null);
  const [deletingSchedule, setDeletingSchedule] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [briefExpanded, setBriefExpanded] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Run & sandbox controls (inside Advanced collapsible section)
  const [precheckPassed, setPrecheckPassed] = useState(true);
  const [worktreeHibernated, setWorktreeHibernated] = useState(false);
  const [capsInput, setCapsInput] = useState('github.read, sessions.dispatch');
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const selectSchedule = useCallback((nextId: string | null) => {
    if (nextId !== selectedIdRef.current) {
      runsRequestSeqRef.current += 1;
      setRuns([]);
      setRunsError(null);
      setCapResult(null);
      setBriefExpanded(false);
    }
    selectedIdRef.current = nextId;
    setSelectedId(nextId);
  }, []);

  const loadRuns = useCallback(async (id: string) => {
    const reqSeq = ++runsRequestSeqRef.current;
    try {
      const res = await apiRequest<ScheduleRunItem[]>(`/api/v1/schedules/${id}/runs`);
      if (isStaleRunResponse(reqSeq, runsRequestSeqRef.current, id, selectedIdRef.current)) {
        return;
      }
      setRuns(Array.isArray(res) ? res : []);
      setRunsError(null);
    } catch (err) {
      if (isStaleRunResponse(reqSeq, runsRequestSeqRef.current, id, selectedIdRef.current)) {
        return;
      }
      setRuns([]);
      setRunsError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadAllRuns = useCallback(async () => {
    try {
      const res = await apiRequest<ScheduleRunItem[]>('/api/v1/schedules/runs?limit=200');
      setAllRuns(Array.isArray(res) ? res : []);
    } catch {
      setAllRuns([]);
    }
  }, []);

  const refresh = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [rawList] = await Promise.all([
          apiRequest<Schedule[]>('/api/v1/schedules'),
          loadAllRuns(),
        ]);
        const list = Array.isArray(rawList) ? rawList : [];
        setSchedules(list);
        setNowMs(Date.now());
        const nextId =
          selectedId && list.some((s) => s.id === selectedId)
            ? selectedId
            : (list[0]?.id ?? null);
        selectSchedule(nextId);
        if (nextId) {
          await loadRuns(nextId);
        } else {
          setRuns([]);
          setRunsError(null);
        }
      } catch {
        if (!silent) {
          setSchedules([]);
          setRuns([]);
          setRunsError(null);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [loadAllRuns, loadRuns, selectSchedule, selectedId],
  );

  useEffect(() => {
    void refresh(false);
  }, [refresh]);

  useEffect(() => {
    setBriefExpanded(false);
  }, [selectedId]);

  // Silent auto-polling every 10s when viewing tasks or global history with any active schedule
  const hasActiveSchedule = useMemo(
    () => schedules.some((s) => s.status === 'active'),
    [schedules],
  );
  const hasRunningRun = useMemo(
    () =>
      runningNow ||
      runs.some((r) => r.status.toLowerCase() === 'running') ||
      allRuns.some((r) => r.status.toLowerCase() === 'running'),
    [allRuns, runningNow, runs],
  );

  useEffect(() => {
    if (viewTab === 'pipelines' || !hasActiveSchedule) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refresh(true);
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [viewTab, hasActiveSchedule, refresh]);

  useEffect(() => {
    if (viewTab === 'pipelines' || !hasRunningRun) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refresh(true);
      }
    }, 1_500);
    return () => window.clearInterval(timer);
  }, [viewTab, hasRunningRun, refresh]);

  const liveScheduleIds = useMemo(
    () => new Set(schedules.map((s) => s.id)),
    [schedules],
  );

  const unreadBySchedule = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of allRuns) {
      if (isRunUnread(r, readRunIds)) {
        counts.set(r.scheduleId, (counts.get(r.scheduleId) ?? 0) + 1);
      }
    }
    return counts;
  }, [allRuns, readRunIds]);

  const totalUnreadCount = useMemo(
    () => allRuns.filter((r) => isRunUnread(r, readRunIds)).length,
    [allRuns, readRunIds],
  );

  const handleMarkRunRead = useCallback((runId: string) => {
    setReadRunIds(markRunRead(runId));
  }, []);

  const handleMarkTaskRunsRead = useCallback(() => {
    setReadRunIds(markRunsRead(runs.map((r) => r.id)));
  }, [runs]);

  const handleMarkAllHistoryRead = useCallback(() => {
    setReadRunIds(markRunsRead(allRuns.map((r) => r.id)));
  }, [allRuns]);

  const selected = useMemo(
    () => schedules.find((s) => s.id === selectedId) ?? null,
    [schedules, selectedId],
  );

  const filteredSchedules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return schedules.filter((s) => {
      if (statusFilter === 'active' && !isScheduleEffectivelyActive(s, nowMs)) return false;
      if (statusFilter === 'paused' && isScheduleEffectivelyActive(s, nowMs)) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.promptOrCommand.toLowerCase().includes(q) ||
        s.agentKind.toLowerCase().includes(q)
      );
    });
  }, [schedules, searchQuery, statusFilter, nowMs]);

  const openBlankModal = () => {
    setEditingScheduleId(null);
    setOpenedFromTemplate(false);
    setModalInitialValues(null);
    setCreateOpen(true);
  };

  const openEditModal = (s: Schedule) => {
    setEditingScheduleId(s.id);
    setOpenedFromTemplate(false);
    setModalInitialValues({
      name: s.name,
      cronExpr: s.cronExpr,
      agentKind: s.agentKind,
      executionMode: s.executionMode === 'script' ? 'script' : 'agent',
      workingDir: s.workingDir || '.',
      promptOrCommand: s.promptOrCommand,
      model: s.model ?? '',
      credentialMode: s.credentialMode === 'bridge' ? 'bridge' : 'native',
      permissionMode:
        s.permissionMode === 'acceptEdits' || s.permissionMode === 'default'
          ? s.permissionMode
          : 'plan',
      persistentSession: Boolean(s.persistentSession),
      preRunHook: s.preRunHook ?? '',
      silentWhenIdle: Boolean(s.silentWhenIdle),
      useWorktree: Boolean(s.useWorktree),
    });
    setCreateOpen(true);
  };

  const openDuplicateModal = (s: Schedule) => {
    setEditingScheduleId(null);
    setOpenedFromTemplate(false);
    setModalInitialValues({
      name: `${s.name} (${t('scheduler.copySuffix')})`,
      cronExpr: s.cronExpr,
      agentKind: s.agentKind,
      executionMode: s.executionMode === 'script' ? 'script' : 'agent',
      workingDir: s.workingDir || '.',
      promptOrCommand: s.promptOrCommand,
      model: s.model ?? '',
      credentialMode: s.credentialMode === 'bridge' ? 'bridge' : 'native',
      permissionMode:
        s.permissionMode === 'acceptEdits' || s.permissionMode === 'default'
          ? s.permissionMode
          : 'plan',
      persistentSession: Boolean(s.persistentSession),
      preRunHook: s.preRunHook ?? '',
      silentWhenIdle: Boolean(s.silentWhenIdle),
      useWorktree: Boolean(s.useWorktree),
    });
    setCreateOpen(true);
  };

  const openFromTemplate = (tpl: AutomationTemplate) => {
    setEditingScheduleId(null);
    setOpenedFromTemplate(true);
    setModalInitialValues({
      name: t(`scheduler.tpl.${tpl.id}.title`),
      cronExpr: tpl.cronExpr,
      agentKind: tpl.agentKind,
      executionMode: tpl.executionMode,
      workingDir: '.',
      promptOrCommand: tpl.prompt,
    });
    setTemplatesOpen(false);
    setCreateOpen(true);
  };

  const handleCreateOrUpdate = async (payload: SchedulerFormPayload) => {
    if (editingScheduleId) {
      const updated = await apiRequest<Schedule>(`/api/v1/schedules/${editingScheduleId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setCreateOpen(false);
      setEditingScheduleId(null);
      selectSchedule(updated.id);
      setNotice(t('scheduler.noticeUpdated', { name: updated.name }));
    } else {
      const created = await apiRequest<Schedule>('/api/v1/schedules', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setCreateOpen(false);
      selectSchedule(created.id);
      setViewTab('tasks');
      setNotice(t('scheduler.noticeCreated', { name: created.name }));
    }
    await refresh(false);
  };

  const handleToggleStatus = async (s: Schedule) => {
    if (pendingToggleIds.includes(s.id)) return;
    const prevStatus = s.status;
    const next = s.status === 'active' ? 'paused' : 'active';
    setPendingToggleIds((prev) => (prev.includes(s.id) ? prev : [...prev, s.id]));
    setSchedules((prev) =>
      prev.map((item) => (item.id === s.id ? { ...item, status: next } : item)),
    );
    try {
      await apiRequest(`/api/v1/schedules/${s.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      await refresh(true);
    } catch (err) {
      setSchedules((prev) =>
        prev.map((item) => (item.id === s.id ? { ...item, status: prevStatus } : item)),
      );
      setNotice(
        t('scheduler.noticeToggleFailed', {
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    } finally {
      setPendingToggleIds((prev) => prev.filter((id) => id !== s.id));
    }
  };

  const handleTrigger = async (overrideScheduleId?: string) => {
    const targetId = overrideScheduleId ?? selected?.id;
    if (!targetId || runningNow) return;
    setRunningNow(true);
    const earlyRefresh = window.setTimeout(() => void refresh(true), 250);
    try {
      const run = await apiRequest<ScheduleRunItem>(`/api/v1/schedules/${targetId}/trigger`, {
        method: 'POST',
        body: JSON.stringify({
          fireSource: 'manual',
          precheckPassed,
          worktreeHibernated,
        }),
      });
      setNotice(t('scheduler.noticeRun', { status: run.status, phase: run.phase }));
      await refresh(true);
      onSessionsMutated?.();
      window.dispatchEvent(new Event('mateone:sessions-updated'));
    } finally {
      window.clearTimeout(earlyRefresh);
      setRunningNow(false);
    }
  };

  const handleAbortRun = async (runId: string) => {
    const stopKey = `sched-run:${runId}`;
    if (isStopPending(stopKey)) return;
    trackStop(stopKey);
    try {
      await apiRequest(`/api/v1/schedules/runs/${encodeURIComponent(runId)}/abort`, {
        method: 'POST',
      });
      setNotice(t('scheduler.noticeRunAborted'));
      await refresh(true);
    } catch (err) {
      clearPendingStop(stopKey);
      setNotice(
        t('scheduler.noticeAbortFailed', {
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  };

  const handleTestWebhook = async (s: Schedule) => {
    if (!s.webhookToken || runningNow) return;
    setRunningNow(true);
    const earlyRefresh = window.setTimeout(() => void refresh(true), 250);
    try {
      if (shouldUseLocalWorkspaceStore()) {
        const res = await fetch(resolvePublicWebhookUrl(s.webhookToken), { method: 'POST' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } else {
        await apiRequest(`/api/v1/schedules/${s.id}/trigger`, {
          method: 'POST',
          body: JSON.stringify({ fireSource: 'webhook' }),
        });
      }
      setNotice(t('scheduler.webhook.testTriggered'));
      await refresh(true);
      onSessionsMutated?.();
      window.dispatchEvent(new Event('mateone:sessions-updated'));
    } finally {
      window.clearTimeout(earlyRefresh);
      setRunningNow(false);
    }
  };

  const handleConfirmDelete = async (keepRuns: boolean) => {
    if (!deleteTarget || deletingSchedule) return;
    setDeletingSchedule(true);
    try {
      await apiRequest(`/api/v1/schedules/${deleteTarget.id}?keepRuns=${keepRuns}`, {
        method: 'DELETE',
      });
      setNotice(
        keepRuns
          ? t('scheduler.noticeScheduleDeletedKept', { name: deleteTarget.name })
          : t('scheduler.noticeScheduleDeletedPurged', { name: deleteTarget.name }),
      );
      setDeleteTarget(null);
      await refresh(false);
    } finally {
      setDeletingSchedule(false);
    }
  };

  const handleDeleteRun = async (runId: string) => {
    await apiRequest(`/api/v1/schedules/runs/${encodeURIComponent(runId)}`, {
      method: 'DELETE',
    });
    setNotice(t('scheduler.noticeRunDeleted'));
    await refresh(true);
  };

  const handleJumpToSchedule = (scheduleId: string) => {
    if (!liveScheduleIds.has(scheduleId)) return;
    selectSchedule(scheduleId);
    setViewTab('tasks');
    void loadRuns(scheduleId);
  };

  const handleValidateCaps = async () => {
    if (!selected) return;
    const capabilities = capsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const decision = await apiRequest<CapabilityDecision>(
      `/api/v1/schedules/${selected.id}/validate-capabilities`,
      {
        method: 'POST',
        body: JSON.stringify({ capabilities }),
      },
    );
    setCapResult(decision);
  };

  const renderTemplateGallery = () => {
    const categories: Array<{ id: AutomationTemplate['category']; title: string }> = [
      { id: 'dev', title: t('scheduler.catDev') },
      { id: 'briefing', title: t('scheduler.catBriefing') },
      { id: 'ops', title: t('scheduler.catOps') },
    ];
    return (
      <div className="space-y-5">
        {categories.map((cat) => {
          const items = AUTOMATION_TEMPLATES.filter((tpl) => tpl.category === cat.id);
          return (
            <section key={cat.id} className="space-y-2">
              <h3
                className="text-[11px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {cat.title}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {items.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => openFromTemplate(tpl)}
                    className="mo-hover flex cursor-pointer flex-col justify-between gap-2 rounded-2xl border p-4 text-left transition-colors"
                    style={{
                      backgroundColor: 'var(--mo-composer-bg)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                          {t(`scheduler.tpl.${tpl.id}.title`)}
                        </span>
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          {describeCron(tpl.cronExpr, locale, t)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                        {t(`scheduler.tpl.${tpl.id}.desc`)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span className="font-mono">{tpl.agentKind}</span>
                      <span>·</span>
                      <span>{tpl.executionMode}</span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    );
  };

  const statusBadgeForSchedule = (
    schedule: Pick<Schedule, 'status' | 'cronExpr' | 'lastRunAt' | 'lastRunStatus' | 'nextRunAt'>,
  ) => {
    if (isOneShotScheduleCompleted(schedule, nowMs)) {
      return {
        cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
        dot: 'bg-slate-400',
        label: t('scheduler.status.completed'),
      };
    }
    if (schedule.status === 'active') {
      return {
        cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
        dot: 'bg-emerald-500',
        label: t('scheduler.filterActive'),
      };
    }
    if (schedule.status === 'hibernated') {
      return {
        cls: 'bg-red-500/15 text-red-700 dark:text-red-300',
        dot: 'bg-red-500',
        label: t('scheduler.status.hibernated'),
      };
    }
    return {
      cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
      dot: 'bg-amber-500',
      label: t('scheduler.filterPaused'),
    };
  };

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col overflow-y-auto p-6 space-y-4">
      <UiPageHeader
        icon={<Timer className="h-5 w-5 shrink-0" style={{ color: 'var(--mo-fg-primary)' }} />}
        title={t('scheduler.pageTitle')}
        subtitle={t('scheduler.pageSubtitle')}
        actions={
          <>
            <button
              type="button"
              onClick={() => setTemplatesOpen(true)}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium leading-none"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('scheduler.templatesBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => void refresh(false)}
              className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              aria-label={t('common.refresh')}
              title={t('common.refresh')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={openBlankModal}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('scheduler.newBtn')}</span>
            </button>
          </>
        }
      />

      {/* Top-level view tabs: keeps tasks & run results immediately above the fold */}
      <div className="flex flex-wrap items-center justify-between gap-2" data-testid="scheduler-view-tabs">
        <UiSegmentedControl
          value={viewTab}
          onChange={setViewTab}
          options={[
            { id: 'tasks', label: t('scheduler.tabTasks'), count: schedules.length, testId: 'scheduler-tab-tasks' },
            {
              id: 'history',
              label: t('scheduler.tabHistory'),
              count: allRuns.length,
              testId: 'scheduler-tab-history',
            },
            { id: 'pipelines', label: t('scheduler.tabPipelines'), testId: 'scheduler-tab-pipelines' },
          ]}
        />
        {viewTab !== 'pipelines' && hasActiveSchedule && (
          <span
            className="inline-flex items-center gap-1.5 text-[11px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span>{t('scheduler.autoRefreshHint')}</span>
          </span>
        )}
      </div>

      {notice && (
        <div
          className="flex items-center justify-between rounded-xl border px-4 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="cursor-pointer text-[11px] opacity-60 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {viewTab === 'pipelines' ? (
        <EnterprisePipelinesPanel />
      ) : viewTab === 'history' ? (
        <div
          data-testid="scheduler-global-history"
          className="flex-1 rounded-2xl border p-5"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            boxShadow: 'var(--mo-composer-shadow)',
          }}
        >
          <SchedulerRunHistoryList
            runs={allRuns}
            showScheduleContext
            liveScheduleIds={liveScheduleIds}
            readRunIds={readRunIds}
            onMarkRunRead={handleMarkRunRead}
            onMarkAllRead={totalUnreadCount > 0 ? handleMarkAllHistoryRead : undefined}
            onJumpToSchedule={handleJumpToSchedule}
            onOpenSession={onOpenSession}
            onRunNow={(sid) => void handleTrigger(sid)}
            onAbortRun={handleAbortRun}
            onDeleteRun={handleDeleteRun}
            runningNow={runningNow}
          />
        </div>
      ) : schedules.length === 0 && !loading ? (
        <UiEmptyState
          icon={<Timer className="h-6 w-6" />}
          title={t('scheduler.emptyTitle')}
          description={
            allRuns.length > 0
              ? t('scheduler.emptyHistoryHint', { count: allRuns.length })
              : t('scheduler.emptyDesc')
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={openBlankModal}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('scheduler.newBtn')}</span>
              </button>
              {allRuns.length > 0 && (
                <button
                  type="button"
                  onClick={() => setViewTab('history')}
                  className="mo-hover inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-xs font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <span>{t('scheduler.viewAllHistoryBtn', { count: allRuns.length })}</span>
                </button>
              )}
            </div>
          }
        >
          {renderTemplateGallery()}
        </UiEmptyState>
      ) : (
        <div
          data-testid="scheduler-master-detail"
          className="grid min-h-[520px] flex-1 overflow-hidden rounded-2xl border lg:grid-cols-[248px_minmax(0,1fr)] xl:grid-cols-[304px_minmax(0,1fr)]"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            boxShadow: 'var(--mo-composer-shadow)',
          }}
        >
          {/* Left Task List Pane */}
          <aside
            className="flex min-h-0 flex-col border-b lg:border-b-0 lg:border-r"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div className="space-y-2.5 border-b p-3" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div
                className="flex h-8 items-center gap-2 rounded-full border px-3"
                style={{
                  backgroundColor: 'var(--mo-composer-bg)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('scheduler.searchPlaceholder')}
                  className="w-full min-w-0 bg-transparent text-xs outline-none"
                />
              </div>

              <UiSegmentedControl
                compact
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { id: 'all', label: t('scheduler.filterAll'), count: schedules.length },
                  {
                    id: 'active',
                    label: t('scheduler.filterActive'),
                    count: schedules.filter((s) => isScheduleEffectivelyActive(s, nowMs)).length,
                  },
                  {
                    id: 'paused',
                    label: t('scheduler.filterPaused'),
                    count: schedules.filter((s) => !isScheduleEffectivelyActive(s, nowMs)).length,
                  },
                ]}
              />
            </div>

            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
              {filteredSchedules.length === 0 ? (
                <div className="py-10 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('scheduler.noMatches')}
                </div>
              ) : (
                filteredSchedules.map((s) => {
                  const active = s.id === selectedId;
                  const badge = statusBadgeForSchedule(s);
                  const nextRel =
                    s.status === 'active' && s.nextRunAt && !isOneShotScheduleCompleted(s, nowMs)
                      ? formatRelativeTime(s.nextRunAt, nowMs, locale, t)
                      : '';
                  const lastOk =
                    s.lastRunStatus === 'succeeded' || s.lastRunStatus === 'completed';
                  const lastFailed = s.lastRunStatus === 'failed';

                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        selectSchedule(s.id);
                        void loadRuns(s.id);
                      }}
                      className={`w-full cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-colors ${
                        active ? 'shadow-2xs' : 'mo-hover border-transparent'
                      }`}
                      style={{
                        backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
                        borderColor: active ? 'var(--mo-border-default)' : 'transparent',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${badge.dot}`} />
                          <span
                            className="truncate text-[13px] font-medium"
                            style={{ color: 'var(--mo-fg-primary)' }}
                          >
                            {s.name}
                          </span>
                        </span>
                        {(() => {
                          const unreadCnt = unreadBySchedule.get(s.id) ?? 0;
                          if (unreadCnt > 0) {
                            return (
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-px text-[9.5px] font-semibold ${
                                  lastFailed
                                    ? 'bg-red-500/20 text-red-700 dark:text-red-300'
                                    : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {unreadCnt}
                              </span>
                            );
                          }
                          if (lastOk) {
                            return (
                              <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-px text-[9.5px] font-medium text-emerald-700 dark:text-emerald-300">
                                {t('scheduler.status.succeeded')}
                              </span>
                            );
                          }
                          if (lastFailed) {
                            return (
                              <span className="shrink-0 rounded-full bg-red-500/15 px-1.5 py-px text-[9.5px] font-medium text-red-700 dark:text-red-300">
                                {t('scheduler.status.failed')}
                              </span>
                            );
                          }
                          return null;
                        })()}
                      </div>
                      <div
                        className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pl-4 text-[11px]"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>{describeCron(s.cronExpr, locale, t)}</span>
                        {nextRel && (
                          <>
                            <span>·</span>
                            <span>{t('scheduler.nextRunLabel', { when: nextRel })}</span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Detail & Run History Pane */}
          <section className="flex min-h-0 min-w-0 flex-col overflow-y-auto p-4 sm:p-6">
            {selected ? (
              <div className="space-y-5">
                {(() => {
                  const badge = statusBadgeForSchedule(selected);
                  const nextRel =
                    selected.status === 'active' &&
                    selected.nextRunAt &&
                    !isOneShotScheduleCompleted(selected, nowMs)
                      ? formatRelativeTime(selected.nextRunAt, nowMs, locale, t)
                      : '';
                  return (
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                            {selected.name}
                          </h2>
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                          >
                            {describeCron(selected.cronExpr, locale, t)}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        <div
                          className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          <span>
                            {selected.executionMode === 'script'
                              ? t('scheduler.modeScriptShort')
                              : `${selected.agentKind} · ${t('scheduler.modeAgentShort')}`}
                          </span>
                          {nextRel && (
                            <>
                              <span>·</span>
                              <span>{t('scheduler.nextRunLabel', { when: nextRel })}</span>
                            </>
                          )}
                          <span>·</span>
                          <code className="font-mono text-[11px] opacity-80">{selected.cronExpr}</code>
                          {selected.model && (
                            <span
                              className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                            >
                              {selected.model}
                            </span>
                          )}
                          {selected.permissionMode && selected.permissionMode !== 'plan' && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                            >
                              {selected.permissionMode}
                            </span>
                          )}
                          {selected.useWorktree && (
                            <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-medium text-violet-700 dark:text-violet-300">
                              {t('scheduler.badge.worktree')}
                            </span>
                          )}
                          {selected.preRunHook && (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                              {t('scheduler.badge.preHook')}
                            </span>
                          )}
                          {selected.silentWhenIdle && (
                            <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                              {t('scheduler.badge.silentIdle')}
                            </span>
                          )}
                          {selected.persistentSession && (
                            <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                              {t('scheduler.badge.persistentSession')}
                            </span>
                          )}
                          {selected.targetSessionId && onOpenSession && (
                            <button
                              type="button"
                              onClick={() => onOpenSession(selected.targetSessionId!)}
                              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-accent-primary)',
                              }}
                            >
                              <span>{t('scheduler.openSession')}</span>
                              <ExternalLink className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={runningNow}
                          onClick={() => void handleTrigger()}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--mo-send-bg)',
                            color: 'var(--mo-send-fg)',
                          }}
                        >
                          {runningNow ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Zap className="h-3.5 w-3.5" />
                          )}
                          <span>{t('scheduler.runNow')}</span>
                        </button>
                        {!isOneShotScheduleCompleted(selected, nowMs) && (
                          <button
                            type="button"
                            disabled={pendingToggleIds.includes(selected.id)}
                            onClick={() => void handleToggleStatus(selected)}
                            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium disabled:cursor-wait disabled:opacity-60"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                          >
                            {pendingToggleIds.includes(selected.id) ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : selected.status === 'active' ? (
                              <Pause className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {selected.status === 'active'
                                ? t('scheduler.pause')
                                : t('scheduler.resume')}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(selected)}
                          className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>{t('scheduler.edit')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openDuplicateModal(selected)}
                          className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>{t('scheduler.duplicate')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(selected)}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border text-red-500 hover:bg-red-500/10"
                          style={{ borderColor: 'var(--mo-border-default)' }}
                          aria-label={t('common.delete')}
                          title={t('common.delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* Collapsible 1-line Task Instruction Brief Bar */}
                <div
                  className="overflow-hidden rounded-xl border"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={briefExpanded}
                    onClick={() => setBriefExpanded((v) => !v)}
                    className="mo-hover flex w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-left text-xs"
                  >
                    <span
                      className="shrink-0 text-[10.5px] font-medium uppercase tracking-wider"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      {selected.executionMode === 'script'
                        ? t('scheduler.scriptCommandLabel')
                        : t('scheduler.promptLabel')}
                    </span>
                    {!briefExpanded && (
                      <span
                        className="min-w-0 flex-1 truncate font-mono text-[11px]"
                        style={{ color: 'var(--mo-fg-secondary)' }}
                        title={selected.promptOrCommand}
                      >
                        {selected.promptOrCommand}
                      </span>
                    )}
                    {briefExpanded && <span className="min-w-0 flex-1" />}
                    {selected.workingDir && (
                      <span
                        className="hidden max-w-[180px] shrink-0 truncate rounded-full px-2 py-0.5 font-mono text-[10px] sm:inline-block"
                        style={{
                          backgroundColor: 'var(--mo-pill-bg)',
                          color: 'var(--mo-fg-muted)',
                        }}
                      >
                        {selected.workingDir}
                      </span>
                    )}
                    {briefExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                    )}
                  </button>
                  {briefExpanded && (
                    <div
                      className="space-y-2 border-t px-3.5 py-3"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      <p
                        className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed"
                        style={{ color: 'var(--mo-fg-primary)' }}
                      >
                        {selected.promptOrCommand}
                      </p>
                      {selected.workingDir && (
                        <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('scheduler.workingDirLabel')}:{' '}
                          <code className="font-mono">{selected.workingDir}</code>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Run History List */}
                {runsError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
                  >
                    {runsError}
                  </div>
                )}
                <SchedulerRunHistoryList
                  runs={runs}
                  readRunIds={readRunIds}
                  onMarkRunRead={handleMarkRunRead}
                  onMarkAllRead={handleMarkTaskRunsRead}
                  onOpenSession={onOpenSession}
                  onRunNow={() => void handleTrigger()}
                  onAbortRun={handleAbortRun}
                  onDeleteRun={handleDeleteRun}
                  runningNow={runningNow}
                />

                {/* Collapsible Advanced Settings */}
                <div
                  className="rounded-xl border"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen((v) => !v)}
                    className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-xs font-medium"
                    style={{ color: 'var(--mo-fg-secondary)' }}
                  >
                    <span>{t('scheduler.advancedSummary')}</span>
                    {advancedOpen ? (
                      <ChevronDown className="h-4 w-4 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0" />
                    )}
                  </button>

                  {advancedOpen && (
                    <div
                      className="space-y-4 border-t p-4 text-xs"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={precheckPassed}
                            onChange={(e) => setPrecheckPassed(e.target.checked)}
                          />
                          <span>{t('scheduler.precheckPassed')}</span>
                        </label>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={worktreeHibernated}
                            onChange={(e) => setWorktreeHibernated(e.target.checked)}
                          />
                          <span>{t('scheduler.worktreeDefer')}</span>
                        </label>
                      </div>

                      {selected.webhookToken && (
                        <div
                          className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-bg-surface)',
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Webhook className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            <code className="truncate font-mono text-[11px]">
                              {resolvePublicWebhookUrl(selected.webhookToken)}
                            </code>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              data-testid="scheduler-webhook-test-btn"
                              disabled={runningNow || selected.status !== 'active'}
                              onClick={() => void handleTestWebhook(selected)}
                              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[11px] disabled:opacity-50"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-primary)',
                              }}
                            >
                              <Zap className="h-3 w-3 text-emerald-500" />
                              <span>{t('scheduler.webhook.testTrigger')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (!selected.webhookToken) return;
                                void copyTextToClipboard(
                                  resolvePublicWebhookUrl(selected.webhookToken),
                                );
                                setCopiedWebhook(true);
                                setTimeout(() => setCopiedWebhook(false), 1500);
                              }}
                              className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px]"
                              style={{ color: 'var(--mo-fg-secondary)' }}
                            >
                              <Copy className="h-3 w-3" />
                              <span>{copiedWebhook ? t('chat.copied') : t('chat.copy')}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <UiInput
                            value={capsInput}
                            onChange={(e) => setCapsInput(e.target.value)}
                            className="flex-1 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => void handleValidateCaps()}
                            className="mo-hover inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium"
                            style={{ borderColor: 'var(--mo-border-default)' }}
                          >
                            <Shield className="h-3.5 w-3.5" />
                            <span>{t('scheduler.validateSandbox')}</span>
                          </button>
                        </div>
                        {capResult && (
                          <div
                            className="rounded-lg border px-3 py-2 text-[11px]"
                            style={{ borderColor: 'var(--mo-border-default)' }}
                          >
                            <strong
                              className={
                                capResult.allowed ? 'text-emerald-500' : 'text-amber-500'
                              }
                            >
                              {capResult.allowed ? 'ALLOWED' : 'BLOCKED'}
                            </strong>{' '}
                            — {capResult.reason}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="my-auto text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('scheduler.selectPrompt')}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Visual Create / Edit Automation Modal */}
      <SchedulerCreateModal
        open={createOpen}
        editingId={editingScheduleId}
        fromTemplate={openedFromTemplate}
        initialValues={modalInitialValues}
        onClose={() => {
          setCreateOpen(false);
          setEditingScheduleId(null);
          setOpenedFromTemplate(false);
        }}
        onSubmit={handleCreateOrUpdate}
      />

      {/* Delete Automation Confirmation Modal */}
      <SchedulerDeleteModal
        open={deleteTarget !== null}
        scheduleName={deleteTarget?.name ?? ''}
        runCount={
          deleteTarget
            ? allRuns.filter((r) => r.scheduleId === deleteTarget.id).length
            : 0
        }
        deleting={deletingSchedule}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      {/* Templates Gallery Modal */}
      <UiModal
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        title={t('scheduler.templatesModalTitle')}
        subtitle={t('scheduler.templatesModalSubtitle')}
        size="xl"
      >
        {renderTemplateGallery()}
      </UiModal>
    </div>
  );
}
