import { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Webhook,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';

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

export function SchedulerView() {
  const { t } = useI18n();
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [runs, setRuns] = useState<ScheduleRun[]>([]);
  const [capResult, setCapResult] = useState<CapabilityDecision | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [cronExpr, setCronExpr] = useState('*/15 * * * *');
  const [agentKind, setAgentKind] = useState('codex');
  const [executionMode, setExecutionMode] = useState('agent');
  const [promptOrCommand, setPromptOrCommand] = useState('');
  const [precheckPassed, setPrecheckPassed] = useState(true);
  const [worktreeHibernated, setWorktreeHibernated] = useState(false);
  const [capsInput, setCapsInput] = useState('github.read, sessions.dispatch');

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
    } finally {
      setLoading(false);
    }
  }, [loadRuns, selectedId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selected = schedules.find((s) => s.id === selectedId) ?? null;

  const handleCreate = async () => {
    if (!name.trim() || !cronExpr.trim() || !promptOrCommand.trim()) return;
    const created = await apiRequest<Schedule>('/api/v1/schedules', {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim(),
        cronExpr: cronExpr.trim(),
        agentKind,
        executionMode,
        promptOrCommand: promptOrCommand.trim(),
      }),
    });
    setName('');
    setPromptOrCommand('');
    setSelectedId(created.id);
    setNotice(`Created schedule "${created.name}".`);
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
    setNotice(`Run recorded: ${run.status} (${run.phase}).`);
    await refresh();
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/api/v1/schedules/${id}`, { method: 'DELETE' });
    setNotice('Deleted schedule.');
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

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <CalendarClock className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
            {t('view.scheduler.title')}
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--mo-fg-muted)' }}>
            5-field UTC cron triggers, precheck & worktree hibernation defer fences, inbound webhooks, and capability sandboxing.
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
        <div className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-4 py-2 text-xs text-blue-500">
          {notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4">
          <section
            className="rounded-xl border p-4 space-y-3"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              New Automation Schedule
            </h2>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Schedule name (e.g. Nightly PR Audit)"
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                value={cronExpr}
                onChange={(e) => setCronExpr(e.target.value)}
                placeholder="*/15 * * * *"
                className="rounded-lg border px-2.5 py-2 text-xs font-mono bg-transparent"
                style={{ borderColor: 'var(--mo-border-default)' }}
              />
              <select
                value={agentKind}
                onChange={(e) => setAgentKind(e.target.value)}
                className="rounded-lg border px-2 py-2 text-xs bg-transparent"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <option value="codex">codex</option>
                <option value="claude-code">claude-code</option>
                <option value="pi">pi</option>
                <option value="agentscope">agentscope</option>
              </select>
              <select
                value={executionMode}
                onChange={(e) => setExecutionMode(e.target.value)}
                className="rounded-lg border px-2 py-2 text-xs bg-transparent"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <option value="agent">agent</option>
                <option value="script">script</option>
              </select>
            </div>
            <textarea
              rows={3}
              value={promptOrCommand}
              onChange={(e) => setPromptOrCommand(e.target.value)}
              placeholder="Prompt or script command..."
              className="w-full rounded-lg border p-2.5 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <button
              type="button"
              onClick={() => void handleCreate()}
              className="w-full inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Create Schedule
            </button>
          </section>

          <section
            className="rounded-xl border p-4 space-y-2"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              Schedules ({schedules.length})
            </h2>
            {schedules.map((s) => {
              const active = s.id === selectedId;
              return (
                <div
                  key={s.id}
                  onClick={() => {
                    setSelectedId(s.id);
                    void loadRuns(s.id);
                  }}
                  className="cursor-pointer rounded-lg border p-3 space-y-1"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                    borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{s.name}</span>
                    <span
                      className={`text-[10px] rounded px-1.5 py-0.5 ${
                        s.status === 'active' ? 'bg-emerald-500/20 text-emerald-600' : 'bg-zinc-500/20 text-zinc-500'
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono" style={{ color: 'var(--mo-fg-muted)' }}>
                    {s.cronExpr} · {s.agentKind} ({s.executionMode})
                  </div>
                </div>
              );
            })}
          </section>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {selected ? (
            <section
              className="rounded-xl border p-4 space-y-4"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">{selected.name}</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--mo-fg-muted)' }}>
                    Next run:{' '}
                    {selected.nextRunAt ? new Date(selected.nextRunAt).toISOString() : 'n/a'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleStatus(selected)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded border px-2.5 py-1.5 text-xs"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    {selected.status === 'active' ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {selected.status === 'active' ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(selected.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded border px-2.5 py-1.5 text-xs text-red-400"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              {selected.webhookToken && (
                <div
                  className="rounded-lg border p-3 flex items-center justify-between gap-2 text-xs"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                >
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Webhook className="h-3.5 w-3.5 text-blue-400" />
                    Inbound Webhook Path:
                  </span>
                  <code className="font-mono text-[11px]">/api/v1/webhooks/{selected.webhookToken}</code>
                </div>
              )}

              {/* Trigger + Precheck/Hibernation fences */}
              <div
                className="rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={precheckPassed}
                      onChange={(e) => setPrecheckPassed(e.target.checked)}
                    />
                    Precheck passed
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={worktreeHibernated}
                      onChange={(e) => setWorktreeHibernated(e.target.checked)}
                    />
                    Simulate worktree hibernated
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => void handleTrigger()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                >
                  <Zap className="h-3.5 w-3.5" />
                  Trigger Run
                </button>
              </div>

              {/* Script Capability Validator */}
              <div
                className="rounded-lg border p-3 space-y-2"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              >
                <div className="flex items-center gap-2">
                  <Shield className="h-3.5 w-3.5 text-amber-400" />
                  <span className="text-xs font-medium">Script Capability Sandbox Check</span>
                </div>
                <div className="flex gap-2">
                  <input
                    value={capsInput}
                    onChange={(e) => setCapsInput(e.target.value)}
                    className="flex-1 rounded border px-2.5 py-1 text-xs font-mono bg-transparent"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleValidateCaps()}
                    className="cursor-pointer rounded border px-3 py-1 text-xs"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    Validate
                  </button>
                </div>
                {capResult && (
                  <div className={`text-xs ${capResult.allowed ? 'text-emerald-600' : 'text-amber-600'}`}>
                    {capResult.reason}
                  </div>
                )}
              </div>

              {/* Run History */}
              <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
                <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                  Run History ({runs.length})
                </h3>
                {runs.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-lg border p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                  >
                    <div>
                      <span className="font-medium">{r.status}</span>{' '}
                      <span style={{ color: 'var(--mo-fg-muted)' }}>
                        ({r.phase} · {r.fireSource})
                      </span>
                      {r.outputSummary && (
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--mo-fg-muted)' }}>
                          {r.outputSummary}
                        </div>
                      )}
                    </div>
                    <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {new Date(r.startedAt).toLocaleTimeString()}
                    </span>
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
              Create an automation schedule to manage cron triggers, webhooks, and run history.
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
