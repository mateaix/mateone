import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  ExternalLink,
  Loader2,
  Pause,
  Play,
  Plus,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { fetchWorkspaceTree } from '../../lib/localRuntime';
import {
  handleLocalScheduleApiRequest,
  type LocalScheduleRecord,
  type LocalScheduleRunRecord,
} from '../../lib/localScheduleStore';
import { UiInput, UiSelect } from '../../components/ui';
import { isPureChatRoot } from '../workspace/directoryBrowseAdapter';

const PRESETS = [
  { cron: '30 8 * * *', labelKey: 'projectSchedule.presetDaily0830' },
  { cron: '0 9 * * *', labelKey: 'projectSchedule.presetDaily0900' },
  { cron: '0 9 * * 1-5', labelKey: 'projectSchedule.presetWeekday0900' },
  { cron: '0 * * * *', labelKey: 'projectSchedule.presetHourly' },
] as const;

function normalizePath(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\/+$/, '');
}

function formatPlainCron(cronExpr: string, t: (key: string) => string): string {
  const trimmed = cronExpr.trim();
  const preset = PRESETS.find((p) => p.cron === trimmed);
  if (preset) return t(preset.labelKey);
  const dailyMatch = trimmed.match(/^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+\*$/);
  if (dailyMatch) {
    const mm = dailyMatch[1].padStart(2, '0');
    const hh = dailyMatch[2].padStart(2, '0');
    return `${hh}:${mm}`;
  }
  return trimmed;
}

export function ProjectScheduleCard({
  rootPath,
  projectName,
  onOpenScheduler,
}: {
  rootPath: string;
  projectName: string;
  onOpenScheduler?: () => void;
}) {
  const { t } = useI18n();
  const [schedules, setSchedules] = useState<LocalScheduleRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [presetCron, setPresetCron] = useState<string>(PRESETS[0].cron);
  const [command, setCommand] = useState('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const validRoot = rootPath.trim() && !isPureChatRoot(rootPath);
  const targetRoot = normalizePath(rootPath);

  const loadSchedules = useCallback(async () => {
    if (!validRoot) {
      setSchedules([]);
      return;
    }
    setLoading(true);
    try {
      const res = await handleLocalScheduleApiRequest('/api/v1/schedules', 'GET', {});
      const list = Array.isArray(res.data) ? (res.data as LocalScheduleRecord[]) : [];
      setSchedules(list);
    } catch {
      setSchedules([]);
    } finally {
      setLoading(false);
    }
  }, [validRoot]);

  useEffect(() => {
    setNotice(null);
    void loadSchedules();
  }, [loadSchedules, rootPath]);

  const matched = useMemo(
    () => schedules.filter((item) => normalizePath(item.workingDir) === targetRoot),
    [schedules, targetRoot],
  );

  // Suggest a sensible command when the project has no schedule yet
  useEffect(() => {
    if (!validRoot || matched.length > 0) return;
    let cancelled = false;
    void fetchWorkspaceTree(rootPath, 2, 60)
      .then((res) => {
        if (cancelled) return;
        const paths = new Set(res.entries.map((e) => e.relativePath));
        if (paths.has('src/cli.mjs')) {
          setCommand('node src/cli.mjs');
        } else if (paths.has('package.json')) {
          setCommand('npm start');
        } else {
          setCommand('');
        }
      })
      .catch(() => {
        if (!cancelled) setCommand('');
      });
    return () => {
      cancelled = true;
    };
  }, [rootPath, validRoot, matched.length]);

  if (!validRoot) return null;

  const handleToggleStatus = async (item: LocalScheduleRecord) => {
    if (busyId) return;
    setBusyId(item.id);
    setNotice(null);
    const nextStatus = item.status === 'active' ? 'paused' : 'active';
    try {
      await handleLocalScheduleApiRequest(
        `/api/v1/schedules/${encodeURIComponent(item.id)}/status`,
        'PATCH',
        { status: nextStatus },
      );
      await loadSchedules();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleRunNow = async (item: LocalScheduleRecord) => {
    if (busyId) return;
    setBusyId(item.id);
    setNotice(null);
    try {
      const res = await handleLocalScheduleApiRequest(
        `/api/v1/schedules/${encodeURIComponent(item.id)}/trigger`,
        'POST',
        { fireSource: 'manual' },
      );
      const run = res.data as LocalScheduleRunRecord | undefined;
      const ok = !run || run.status === 'succeeded';
      setNotice({
        kind: ok ? 'ok' : 'err',
        text: ok
          ? t('projectSchedule.runSucceeded', { name: item.name })
          : t('projectSchedule.runFinished', { status: run.status }),
      });
      await loadSchedules();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async () => {
    const cmd = command.trim();
    if (!cmd || creating) return;
    setCreating(true);
    setNotice(null);
    try {
      await handleLocalScheduleApiRequest('/api/v1/schedules', 'POST', {
        name: t('projectSchedule.defaultName', { name: projectName }),
        cronExpr: presetCron,
        agentKind: 'codex',
        executionMode: 'script',
        workspaceKind: 'local',
        workingDir: rootPath,
        promptOrCommand: cmd,
      });
      setNotice({ kind: 'ok', text: t('projectSchedule.createdOk') });
      await loadSchedules();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      data-testid="project-schedule-card"
      className="space-y-2.5 rounded-2xl border px-4 py-3"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
          <CalendarClock className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
          <span>{t('projectSchedule.title')}</span>
        </div>
        {onOpenScheduler && (
          <button
            type="button"
            onClick={onOpenScheduler}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <span>{t('projectSchedule.manageAll')}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </button>
        )}
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
            notice.kind === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-400'
          }`}
        >
          {notice.text}
        </div>
      )}

      {loading && schedules.length === 0 ? (
        <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : matched.length > 0 ? (
        <div className="space-y-2">
          {matched.map((item) => {
            const isActive = item.status === 'active';
            const isBusy = busyId === item.id;
            return (
              <div
                key={item.id}
                data-testid={`project-schedule-row-${item.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                      {item.name}
                    </span>
                    <span
                      className="rounded-full border px-2 py-0.5 text-[10px]"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {formatPlainCron(item.cronExpr, t)}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        isActive
                          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'bg-zinc-500/12 text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {isActive ? t('projectSchedule.statusActive') : t('projectSchedule.statusPaused')}
                    </span>
                  </div>
                  <div className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {item.promptOrCommand}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRunNow(item)}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium disabled:opacity-50"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                  >
                    {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 shrink-0" />}
                    <span>{t('projectSchedule.runNow')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleStatus(item)}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium disabled:opacity-50"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {isActive ? <Pause className="h-3 w-3 shrink-0" /> : <Play className="h-3 w-3 shrink-0" />}
                    <span>{isActive ? t('projectSchedule.pause') : t('projectSchedule.resume')}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('projectSchedule.emptyHint')}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36 shrink-0">
              <UiSelect
                variant="field"
                value={presetCron}
                onChange={setPresetCron}
                options={PRESETS.map((p) => ({ value: p.cron, label: t(p.labelKey) }))}
                className="w-full"
                ariaLabel={t('projectSchedule.frequencyLabel')}
              />
            </div>
            <UiInput
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder={t('projectSchedule.commandPlaceholder')}
              className="min-w-[180px] flex-1 font-mono text-xs"
            />
            <button
              type="button"
              data-testid="project-schedule-create-btn"
              disabled={!command.trim() || creating}
              onClick={() => void handleCreate()}
              className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5 shrink-0" />}
              <span>{t('projectSchedule.enable')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
