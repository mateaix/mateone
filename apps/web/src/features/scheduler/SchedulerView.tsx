import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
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
import { formatRelativeTime } from './schedulerCronHumanizer';
import {
  SchedulerCreateModal,
  type SchedulerFormPayload,
} from './SchedulerCreateModal';
import {
  SchedulerRunHistoryList,
  type ScheduleRunItem,
} from './SchedulerRunHistoryList';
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
type ViewTab = 'tasks' | 'pipelines';

export function SchedulerView({
  onOpenSession,
}: { onOpenSession?: (sessionId: string) => void } = {}) {
  const { t, locale } = useI18n();

  const [viewTab, setViewTab] = useState<ViewTab>('tasks');
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [runs, setRuns] = useState<ScheduleRunItem[]>([]);
  const [capResult, setCapResult] = useState<CapabilityDecision | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningNow, setRunningNow] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // List filters
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & advanced disclosure
  const [createOpen, setCreateOpen] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [modalInitialValues, setModalInitialValues] =
    useState<Partial<SchedulerFormPayload> | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Run & sandbox controls (inside Advanced collapsible section)
  const [precheckPassed, setPrecheckPassed] = useState(true);
  const [worktreeHibernated, setWorktreeHibernated] = useState(false);
  const [capsInput, setCapsInput] = useState('github.read, sessions.dispatch');
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const loadRuns = useCallback(async (id: string) => {
    const res = await apiRequest<ScheduleRunItem[]>(`/api/v1/schedules/${id}/runs`);
    setRuns(Array.isArray(res) ? res : []);
  }, []);

  const refresh = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const rawList = await apiRequest<Schedule[]>('/api/v1/schedules');
        const list = Array.isArray(rawList) ? rawList : [];
        setSchedules(list);
        setNowMs(Date.now());
        const nextId =
          selectedId && list.some((s) => s.id === selectedId)
            ? selectedId
            : (list[0]?.id ?? null);
        setSelectedId(nextId);
        if (nextId) {
          await loadRuns(nextId);
        } else {
          setRuns([]);
        }
      } catch {
        if (!silent) {
          setSchedules([]);
          setRuns([]);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [loadRuns, selectedId],
  );

  useEffect(() => {
    void refresh(false);
  }, [refresh]);

  // Silent auto-polling every 10s when viewing tasks with any active schedule
  const hasActiveSchedule = useMemo(
    () => schedules.some((s) => s.status === 'active'),
    [schedules],
  );

  useEffect(() => {
    if (viewTab !== 'tasks' || !hasActiveSchedule) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refresh(true);
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [viewTab, hasActiveSchedule, refresh]);

  const selected = useMemo(
    () => schedules.find((s) => s.id === selectedId) ?? null,
    [schedules, selectedId],
  );

  const filteredSchedules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return schedules.filter((s) => {
      if (statusFilter === 'active' && s.status !== 'active') return false;
      if (statusFilter === 'paused' && s.status === 'active') return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.promptOrCommand.toLowerCase().includes(q) ||
        s.agentKind.toLowerCase().includes(q)
      );
    });
  }, [schedules, searchQuery, statusFilter]);

  const openBlankModal = () => {
    setEditingScheduleId(null);
    setModalInitialValues(null);
    setCreateOpen(true);
  };

  const openEditModal = (s: Schedule) => {
    setEditingScheduleId(s.id);
    setModalInitialValues({
      name: s.name,
      cronExpr: s.cronExpr,
      agentKind: s.agentKind,
      executionMode: s.executionMode === 'script' ? 'script' : 'agent',
      workingDir: s.workingDir || '.',
      promptOrCommand: s.promptOrCommand,
    });
    setCreateOpen(true);
  };

  const openDuplicateModal = (s: Schedule) => {
    setEditingScheduleId(null);
    setModalInitialValues({
      name: `${s.name} (${t('scheduler.copySuffix')})`,
      cronExpr: s.cronExpr,
      agentKind: s.agentKind,
      executionMode: s.executionMode === 'script' ? 'script' : 'agent',
      workingDir: s.workingDir || '.',
      promptOrCommand: s.promptOrCommand,
    });
    setCreateOpen(true);
  };

  const openFromTemplate = (tpl: AutomationTemplate) => {
    setEditingScheduleId(null);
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
      setSelectedId(updated.id);
      setNotice(t('scheduler.noticeUpdated', { name: updated.name }));
    } else {
      const created = await apiRequest<Schedule>('/api/v1/schedules', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setCreateOpen(false);
      setSelectedId(created.id);
      setViewTab('tasks');
      setNotice(t('scheduler.noticeCreated', { name: created.name }));
    }
    await refresh(false);
  };

  const handleToggleStatus = async (s: Schedule) => {
    const next = s.status === 'active' ? 'paused' : 'active';
    await apiRequest(`/api/v1/schedules/${s.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    await refresh(true);
  };

  const handleTrigger = async () => {
    if (!selected || runningNow) return;
    setRunningNow(true);
    try {
      const run = await apiRequest<ScheduleRunItem>(`/api/v1/schedules/${selected.id}/trigger`, {
        method: 'POST',
        body: JSON.stringify({
          fireSource: 'manual',
          precheckPassed,
          worktreeHibernated,
        }),
      });
      setNotice(t('scheduler.noticeRun', { status: run.status, phase: run.phase }));
      await refresh(true);
    } finally {
      setRunningNow(false);
    }
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/api/v1/schedules/${id}`, { method: 'DELETE' });
    setNotice(t('scheduler.noticeDeleted'));
    await refresh(false);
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

  const statusBadgeForSchedule = (status: string) => {
    if (status === 'active') {
      return {
        cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
        dot: 'bg-emerald-500',
        label: t('scheduler.filterActive'),
      };
    }
    if (status === 'hibernated') {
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
            { id: 'pipelines', label: t('scheduler.tabPipelines'), testId: 'scheduler-tab-pipelines' },
          ]}
        />
        {viewTab === 'tasks' && hasActiveSchedule && (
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
      ) : schedules.length === 0 && !loading ? (
        <UiEmptyState
          icon={<Timer className="h-6 w-6" />}
          title={t('scheduler.emptyTitle')}
          description={t('scheduler.emptyDesc')}
          action={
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
          }
        >
          {renderTemplateGallery()}
        </UiEmptyState>
      ) : (
        <div
          data-testid="scheduler-master-detail"
          className="grid min-h-[520px] flex-1 overflow-hidden rounded-2xl border lg:grid-cols-[312px_1fr]"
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
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { id: 'all', label: t('scheduler.filterAll'), count: schedules.length },
                  {
                    id: 'active',
                    label: t('scheduler.filterActive'),
                    count: schedules.filter((s) => s.status === 'active').length,
                  },
                  {
                    id: 'paused',
                    label: t('scheduler.filterPaused'),
                    count: schedules.filter((s) => s.status !== 'active').length,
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
                  const badge = statusBadgeForSchedule(s.status);
                  const nextRel =
                    s.status === 'active' && s.nextRunAt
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
                        setSelectedId(s.id);
                        setCapResult(null);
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
                        {lastOk && (
                          <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-px text-[9.5px] font-medium text-emerald-700 dark:text-emerald-300">
                            {t('scheduler.status.succeeded')}
                          </span>
                        )}
                        {lastFailed && (
                          <span className="shrink-0 rounded-full bg-red-500/15 px-1.5 py-px text-[9.5px] font-medium text-red-700 dark:text-red-300">
                            {t('scheduler.status.failed')}
                          </span>
                        )}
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
          <section className="flex min-h-0 flex-col overflow-y-auto p-6">
            {selected ? (
              <div className="space-y-5">
                {(() => {
                  const badge = statusBadgeForSchedule(selected.status);
                  const nextRel =
                    selected.status === 'active' && selected.nextRunAt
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
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(selected)}
                          className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        >
                          {selected.status === 'active' ? (
                            <>
                              <Pause className="h-3.5 w-3.5" />
                              <span>{t('scheduler.pause')}</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" />
                              <span>{t('scheduler.resume')}</span>
                            </>
                          )}
                        </button>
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
                          onClick={() => void handleDelete(selected.id)}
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

                {/* Task Instruction Card */}
                <div
                  className="rounded-xl border p-4"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <div
                    className="mb-1.5 text-[11px] font-medium uppercase tracking-wider"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {selected.executionMode === 'script'
                      ? t('scheduler.scriptCommandLabel')
                      : t('scheduler.promptLabel')}
                  </div>
                  <p className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed" style={{ color: 'var(--mo-fg-primary)' }}>
                    {selected.promptOrCommand}
                  </p>
                </div>

                {/* Run History List */}
                <SchedulerRunHistoryList
                  runs={runs}
                  onOpenSession={onOpenSession}
                  onRunNow={() => void handleTrigger()}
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
                              /api/v1/webhooks/{selected.webhookToken}
                            </code>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              void copyTextToClipboard(
                                `${window.location.origin}/api/v1/webhooks/${selected.webhookToken}`,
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
        initialValues={modalInitialValues}
        onClose={() => {
          setCreateOpen(false);
          setEditingScheduleId(null);
        }}
        onSubmit={handleCreateOrUpdate}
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
