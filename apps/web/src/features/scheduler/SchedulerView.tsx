import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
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
  UiSelect,
  UiTextarea,
} from '../../components/ui';
import {
  AUTOMATION_TEMPLATES,
  FREQUENCY_PRESETS,
  describeCron,
  type AutomationTemplate,
} from './schedulerTemplates';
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
  nextRunAt: number | null;
  createdAt: number;
  updatedAt: number;
}

interface ScheduleRun {
  id: string;
  scheduleId: string;
  fireSource: string;
  status: string;
  phase: string;
  outputSummary: string | null;
  startedAt: number;
  finishedAt: number | null;
}

interface CapabilityDecision {
  allowed: boolean;
  granted: string[];
  denied: string[];
  reason: string;
}

type StatusFilter = 'all' | 'active' | 'paused';

export function SchedulerView({ onOpenSession }: { onOpenSession?: (sessionId: string) => void } = {}) {
  const { t, locale } = useI18n();

  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [runs, setRuns] = useState<ScheduleRun[]>([]);
  const [capResult, setCapResult] = useState<CapabilityDecision | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  // List filters
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & advanced disclosure
  const [createOpen, setCreateOpen] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Create / Edit form state (inside UiModal)
  const [name, setName] = useState('');
  const [cronExpr, setCronExpr] = useState('0 9 * * 1-5');
  const [frequencyId, setFrequencyId] = useState('workday9');
  const [agentKind, setAgentKind] = useState('claude-code');
  const [executionMode, setExecutionMode] = useState('agent');
  const [workingDir, setWorkingDir] = useState('.');
  const [promptOrCommand, setPromptOrCommand] = useState('');

  // Run & sandbox controls (inside Advanced collapsible section)
  const [precheckPassed, setPrecheckPassed] = useState(true);
  const [worktreeHibernated, setWorktreeHibernated] = useState(false);
  const [capsInput, setCapsInput] = useState('github.read, sessions.dispatch');
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const loadRuns = useCallback(async (id: string) => {
    const res = await apiRequest<ScheduleRun[]>(`/api/v1/schedules/${id}/runs`);
    setRuns(res);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiRequest<Schedule[]>('/api/v1/schedules');
      setSchedules(list);
      const nextId =
        selectedId && list.some((s) => s.id === selectedId) ? selectedId : (list[0]?.id ?? null);
      setSelectedId(nextId);
      if (nextId) {
        await loadRuns(nextId);
      } else {
        setRuns([]);
      }
    } catch {
      setSchedules([]);
      setRuns([]);
    } finally {
      setLoading(false);
    }
  }, [loadRuns, selectedId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selected = useMemo(
    () => schedules.find((s) => s.id === selectedId) ?? null,
    [schedules, selectedId],
  );

  const filteredSchedules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return schedules.filter((s) => {
      if (statusFilter === 'active' && s.status !== 'active') return false;
      if (statusFilter === 'paused' && s.status !== 'paused') return false;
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
    setName('');
    setFrequencyId('workday9');
    setCronExpr('0 9 * * 1-5');
    setAgentKind('claude-code');
    setExecutionMode('agent');
    setWorkingDir('.');
    setPromptOrCommand('');
    setCreateOpen(true);
  };

  const openEditModal = (s: Schedule) => {
    setEditingScheduleId(s.id);
    setName(s.name);
    const matchingPreset = FREQUENCY_PRESETS.find((p) => p.cronExpr === s.cronExpr);
    setFrequencyId(matchingPreset ? matchingPreset.id : 'custom');
    setCronExpr(s.cronExpr);
    setAgentKind(s.agentKind);
    setExecutionMode(s.executionMode);
    setWorkingDir(s.workingDir || '.');
    setPromptOrCommand(s.promptOrCommand);
    setCreateOpen(true);
  };

  const openDuplicateModal = (s: Schedule) => {
    setEditingScheduleId(null);
    setName(`${s.name} (${t('scheduler.copySuffix')})`);
    const matchingPreset = FREQUENCY_PRESETS.find((p) => p.cronExpr === s.cronExpr);
    setFrequencyId(matchingPreset ? matchingPreset.id : 'custom');
    setCronExpr(s.cronExpr);
    setAgentKind(s.agentKind);
    setExecutionMode(s.executionMode);
    setWorkingDir(s.workingDir || '.');
    setPromptOrCommand(s.promptOrCommand);
    setCreateOpen(true);
  };

  const openFromTemplate = (tpl: AutomationTemplate) => {
    setEditingScheduleId(null);
    setName(t(`scheduler.tpl.${tpl.id}.title`));
    const matchingPreset = FREQUENCY_PRESETS.find((p) => p.cronExpr === tpl.cronExpr);
    setFrequencyId(matchingPreset ? matchingPreset.id : 'custom');
    setCronExpr(tpl.cronExpr);
    setAgentKind(tpl.agentKind);
    setExecutionMode(tpl.executionMode);
    setWorkingDir('.');
    setPromptOrCommand(tpl.prompt);
    setTemplatesOpen(false);
    setCreateOpen(true);
  };

  const handleCreateOrUpdate = async () => {
    if (!name.trim() || !cronExpr.trim() || !promptOrCommand.trim()) return;
    const payload = {
      name: name.trim(),
      cronExpr: cronExpr.trim(),
      agentKind,
      executionMode,
      workingDir: workingDir.trim() || '.',
      promptOrCommand: promptOrCommand.trim(),
    };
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
      setNotice(t('scheduler.noticeCreated', { name: created.name }));
    }
    await refresh();
  };

  const handleToggleStatus = async (s: Schedule) => {
    const next = s.status === 'active' ? 'paused' : 'active';
    await apiRequest(`/api/v1/schedules/${s.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    await refresh();
  };

  const handleTrigger = async () => {
    if (!selected) return;
    const run = await apiRequest<ScheduleRun>(`/api/v1/schedules/${selected.id}/trigger`, {
      method: 'POST',
      body: JSON.stringify({
        fireSource: 'manual',
        precheckPassed,
        worktreeHibernated,
      }),
    });
    setNotice(t('scheduler.noticeRun', { status: run.status, phase: run.phase }));
    await refresh();
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/api/v1/schedules/${id}`, { method: 'DELETE' });
    setNotice(t('scheduler.noticeDeleted'));
    await refresh();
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

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col overflow-y-auto p-6 space-y-5">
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
              onClick={() => void refresh()}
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

      <EnterprisePipelinesPanel />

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

      {schedules.length === 0 && !loading ? (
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
          className="grid min-h-[540px] flex-1 overflow-hidden rounded-2xl border lg:grid-cols-[300px_1fr]"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            boxShadow: 'var(--mo-composer-shadow)',
          }}
        >
          {/* Left Task List Pane (Master-Detail Style) */}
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
                    count: schedules.filter((s) => s.status === 'paused').length,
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
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              s.status === 'active' ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                          <span
                            className="truncate text-[13px] font-medium"
                            style={{ color: 'var(--mo-fg-primary)' }}
                          >
                            {s.name}
                          </span>
                        </span>
                      </div>
                      <div
                        className="mt-1 flex items-center gap-1.5 pl-4 text-[11px]"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>{describeCron(s.cronExpr, locale, t)}</span>
                        <span>·</span>
                        <span className="truncate font-mono">{s.agentKind}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Run History & Controls Pane */}
          <section className="flex min-h-0 flex-col overflow-y-auto p-6">
            {selected ? (
              <div className="space-y-5">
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
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          selected.status === 'active'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-amber-500/15 text-amber-500'
                        }`}
                      >
                        {selected.status === 'active'
                          ? t('scheduler.filterActive')
                          : t('scheduler.filterPaused')}
                      </span>
                    </div>
                    <div className="mt-1 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      {selected.agentKind} · {selected.executionMode} · Cron:{' '}
                      <code className="font-mono">{selected.cronExpr}</code>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleTrigger()}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--mo-send-bg)',
                        color: 'var(--mo-send-fg)',
                      }}
                    >
                      <Zap className="h-3.5 w-3.5" />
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
                  <p className="whitespace-pre-wrap text-xs leading-relaxed" style={{ color: 'var(--mo-fg-primary)' }}>
                    {selected.promptOrCommand}
                  </p>
                </div>

                {/* Run History */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {t('scheduler.runHistory', { count: runs.length })}
                  </h3>
                  {runs.length === 0 ? (
                    <div
                      className="rounded-xl border border-dashed px-4 py-8 text-center text-xs"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                    >
                      {t('scheduler.noRuns')}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {runs.map((r) => {
                        const sessMatch = /^\[session:([^\]]+)\]\s*/.exec(r.outputSummary ?? '');
                        const runSessionId = sessMatch?.[1] ?? null;
                        const cleanSummary = sessMatch
                          ? (r.outputSummary ?? '').slice(sessMatch[0].length)
                          : r.outputSummary;
                        return (
                          <div
                            key={r.id}
                            className="space-y-1.5 rounded-xl border p-3.5 text-xs"
                            style={{
                              backgroundColor: 'var(--mo-bg-surface)',
                              borderColor: 'var(--mo-border-default)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                    r.status === 'completed'
                                      ? 'bg-emerald-500/15 text-emerald-500'
                                      : r.status === 'deferred'
                                        ? 'bg-amber-500/15 text-amber-500'
                                        : r.status === 'failed'
                                          ? 'bg-red-500/15 text-red-500'
                                          : 'bg-blue-500/15 text-blue-500'
                                  }`}
                                >
                                  {r.status}
                                </span>
                                <span className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                                  {r.phase}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                {runSessionId && onOpenSession && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenSession(runSessionId)}
                                    className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium"
                                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-accent-primary)' }}
                                  >
                                    <span>{t('scheduler.openSession')}</span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </button>
                                )}
                                <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                  {r.fireSource}
                                </span>
                              </div>
                            </div>
                            {cleanSummary && (
                              <div className="whitespace-pre-wrap" style={{ color: 'var(--mo-fg-secondary)' }}>
                                {cleanSummary}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Collapsible Advanced Settings (Webhook, Defer Fence, Capability Sandbox) */}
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
                    <span>
                      {t('scheduler.advancedSummary')}
                    </span>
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
                        <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}>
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
                          <div className="rounded-lg border px-3 py-2 text-[11px]" style={{ borderColor: 'var(--mo-border-default)' }}>
                            <strong className={capResult.allowed ? 'text-emerald-500' : 'text-amber-500'}>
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

      {/* Create / Edit Automation Modal */}
      <UiModal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingScheduleId(null);
        }}
        title={
          editingScheduleId
            ? t('scheduler.editModalTitle')
            : t('scheduler.newModalTitle')
        }
        subtitle={t('scheduler.modalSubtitle')}
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setEditingScheduleId(null);
              }}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={!name.trim() || !cronExpr.trim() || !promptOrCommand.trim()}
              onClick={() => void handleCreateOrUpdate()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                {editingScheduleId
                  ? t('common.save')
                  : t('scheduler.createAutomation')}
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <label className="block space-y-1.5">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('scheduler.workingDirLabel')}
            </span>
            <UiInput
              value={workingDir}
              onChange={(e) => setWorkingDir(e.target.value)}
              placeholder="."
              className="font-mono"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('scheduler.nameLabel')}
            </span>
            <UiInput
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('scheduler.namePlaceholder')}
            />
          </label>

          <div className="space-y-1.5">
            <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('scheduler.cadenceLabel')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {FREQUENCY_PRESETS.map((preset) => {
                const active = frequencyId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setFrequencyId(preset.id);
                      if (preset.cronExpr) setCronExpr(preset.cronExpr);
                    }}
                    className={`h-7 cursor-pointer rounded-full border px-3 text-[11px] font-medium transition-colors ${
                      active ? 'shadow-2xs' : 'mo-hover'
                    }`}
                    style={{
                      backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                      borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                      color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {t(`scheduler.freq.${preset.id}`)}
                  </button>
                );
              })}
            </div>
            {frequencyId === 'custom' && (
              <UiInput
                value={cronExpr}
                onChange={(e) => setCronExpr(e.target.value)}
                placeholder="*/15 * * * *"
                className="mt-2 font-mono"
              />
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('scheduler.harnessLabel')}
              </span>
              <UiSelect
                variant="field"
                ariaLabel="Agent Harness"
                value={agentKind}
                onChange={setAgentKind}
                options={[
                  { value: 'claude-code', label: 'Claude Code' },
                  { value: 'codex', label: 'Codex' },
                  { value: 'pi', label: 'Pi' },
                  { value: 'agentscope', label: 'AgentScope' },
                ]}
              />
            </label>
            <label className="space-y-1.5">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('scheduler.execModeLabel')}
              </span>
              <UiSelect
                variant="field"
                ariaLabel="Execution Mode"
                value={executionMode}
                onChange={setExecutionMode}
                options={[
                  { value: 'agent', label: t('scheduler.modeAgent') },
                  { value: 'script', label: t('scheduler.modeScript') },
                ]}
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('scheduler.workingDirLabel')}
            </span>
            <UiInput
              value={workingDir}
              onChange={(e) => setWorkingDir(e.target.value)}
              placeholder="."
              className="font-mono"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {executionMode === 'script'
                ? t('scheduler.scriptFieldLabel')
                : t('scheduler.promptFieldLabel')}
            </span>
            <UiTextarea
              rows={4}
              value={promptOrCommand}
              onChange={(e) => setPromptOrCommand(e.target.value)}
              placeholder={
                executionMode === 'script'
                  ? 'git status -s'
                  : t('scheduler.promptFieldPlaceholder')
              }
            />
          </label>
        </div>
      </UiModal>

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
