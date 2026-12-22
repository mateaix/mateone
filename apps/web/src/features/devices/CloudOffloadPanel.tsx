import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Play, RefreshCw, Server, XCircle } from 'lucide-react';
import { offloadApi, type OffloadJobRecord } from '../../lib/enterpriseP2';
import { ENTERPRISE_EVENT_NAME, type EnterpriseRealtimeEvent } from '../../lib/enterpriseEventStream';
import { useI18n } from '../../i18n';
import { UiInput } from '../../components/ui';

interface TargetOption {
  id: string;
  label: string;
  type: 'cloud_sandbox' | 'ssh_host';
}

const DEFAULT_TARGETS: TargetOption[] = [
  { id: 'managed-sandbox-8c32g', label: 'Managed Cloud Sandbox (8c/32g)', type: 'cloud_sandbox' },
  { id: 'corp-build-ssh', label: 'Corporate Build Farm (SSH)', type: 'ssh_host' },
];

export function CloudOffloadPanel({
  sshHosts,
  clouds,
}: {
  sshHosts: Array<{ id: string; alias: string; hostname: string }>;
  clouds: Array<{ id: string; name: string; spec: string }>;
}) {
  const { t } = useI18n();
  const [jobs, setJobs] = useState<OffloadJobRecord[]>([]);
  const [online, setOnline] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [command, setCommand] = useState('cargo test --workspace && npm run build');
  const [selectedTargetId, setSelectedTargetId] = useState(DEFAULT_TARGETS[0].id);
  const [notice, setNotice] = useState<string | null>(null);

  const targets: TargetOption[] = [];
  const seenTargetIds = new Set<string>();
  for (const item of [
    ...DEFAULT_TARGETS,
    ...clouds.map((c) => ({ id: c.id, label: `${c.name} (${c.spec})`, type: 'cloud_sandbox' as const })),
    ...sshHosts.map((s) => ({ id: s.id, label: `${s.alias} (${s.hostname})`, type: 'ssh_host' as const })),
  ]) {
    if (!seenTargetIds.has(item.id)) {
      seenTargetIds.add(item.id);
      targets.push(item);
    }
  }

  useEffect(() => {
    if (!targets.some((item) => item.id === selectedTargetId) && targets.length > 0) {
      setSelectedTargetId(targets[0].id);
    }
  }, [selectedTargetId, targets]);

  const loadJobs = useCallback(async () => {
    const res = await offloadApi.listJobs();
    setJobs(res.jobs);
    setOnline(res.online);
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    const onEnterpriseEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<EnterpriseRealtimeEvent>).detail;
      if (detail?.topic === 'enterprise.offload.updated') {
        void loadJobs();
      }
    };
    window.addEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
    return () => window.removeEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
  }, [loadJobs]);

  const handleDispatch = async () => {
    const cleanTitle = title.trim() || t('offload.defaultTaskTitle');
    if (!command.trim()) return;
    const chosen = targets.find((item) => item.id === selectedTargetId) ?? DEFAULT_TARGETS[0];
    setBusyId('dispatch');
    setNotice(null);
    try {
      await offloadApi.dispatchJob({
        title: cleanTitle,
        targetType: chosen.type,
        targetId: chosen.id,
        targetLabel: chosen.label,
        commandOrPrompt: command.trim(),
      });
      setTitle('');
      setNotice(t('offload.dispatchedNotice', { target: chosen.label }));
      await loadJobs();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Offload failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleComplete = async (id: string) => {
    setBusyId(id);
    setNotice(null);
    try {
      await offloadApi.completeJob(id);
      await loadJobs();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (id: string) => {
    setBusyId(id);
    setNotice(null);
    try {
      await offloadApi.cancelJob(id);
      await loadJobs();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const statusColor = (status: string) => {
    if (status === 'completed') return '#059669';
    if (status === 'cancelled' || status === 'failed') return '#ef4444';
    return '#2563eb';
  };

  const statusLabel = (status: string) => {
    if (status === 'completed') return t('offload.status.completed');
    if (status === 'cancelled') return t('offload.status.cancelled');
    if (status === 'failed') return t('offload.status.failed');
    return t('offload.status.running');
  };

  return (
    <section
      data-testid="cloud-offload-panel"
      className="space-y-4 rounded-2xl border p-5"
      style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Cloud className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('offload.title')}
            </h3>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: online ? 'rgba(16,185,129,0.14)' : 'var(--mo-pill-bg)',
                color: online ? '#059669' : 'var(--mo-fg-muted)',
              }}
            >
              {online ? t('offload.onlineBadge') : t('offload.offlineBadge')}
            </span>
          </div>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('offload.subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadJobs()}
          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <RefreshCw className="h-3 w-3" />
          <span>{t('common.refresh')}</span>
        </button>
      </div>

      {/* Target selector pills */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span style={{ color: 'var(--mo-fg-muted)' }}>{t('offload.targetLabel')}</span>
        {targets.map((tgt) => {
          const active = selectedTargetId === tgt.id;
          return (
            <button
              key={tgt.id}
              type="button"
              onClick={() => setSelectedTargetId(tgt.id)}
              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 font-medium"
              style={{
                backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              {tgt.type === 'ssh_host' ? <Server className="h-3 w-3" /> : <Cloud className="h-3 w-3" />}
              <span>{tgt.label}</span>
            </button>
          );
        })}
      </div>

      {/* Dispatch form */}
      <div className="grid gap-2 md:grid-cols-[1fr_1.4fr_auto]">
        <UiInput
          data-testid="offload-title-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('offload.titlePlaceholder')}
        />
        <UiInput
          data-testid="offload-command-input"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder={t('offload.commandPlaceholder')}
          className="font-mono"
        />
        <button
          type="button"
          data-testid="offload-dispatch-btn"
          disabled={!online || busyId === 'dispatch' || !command.trim()}
          onClick={() => void handleDispatch()}
          className="mo-hover inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: 'var(--mo-accent-primary)' }}
        >
          <Play className="h-3.5 w-3.5" />
          <span>{t('offload.dispatchBtn')}</span>
        </button>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border px-3 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-accent-primary)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          {notice}
        </div>
      )}

      {/* Offload Jobs List */}
      <div data-testid="offload-jobs-list" className="space-y-2">
        {jobs.length === 0 ? (
          <div
            className="rounded-xl border px-3 py-4 text-center text-[11px]"
            style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
          >
            {t('offload.empty')}
          </div>
        ) : (
          jobs.slice(0, 6).map((job) => (
            <div
              key={job.id}
              className="space-y-2 rounded-xl border p-3 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {job.title}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{ backgroundColor: 'var(--mo-pill-bg)', color: statusColor(job.status) }}
                  >
                    {statusLabel(job.status)} · {job.progressPct}%
                  </span>
                  <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {job.targetLabel}
                  </span>
                </div>
                {job.status === 'running' && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="offload-complete-btn"
                      disabled={busyId === job.id}
                      onClick={() => void handleComplete(job.id)}
                      className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>{t('offload.markCompleteBtn')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="offload-cancel-btn"
                      disabled={busyId === job.id}
                      onClick={() => void handleCancel(job.id)}
                      className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-500"
                    >
                      <XCircle className="h-3 w-3" />
                      <span>{t('offload.cancelBtn')}</span>
                    </button>
                  </div>
                )}
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--mo-bg-elevated)' }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${job.progressPct}%`, backgroundColor: statusColor(job.status) }}
                />
              </div>
              <pre
                className="overflow-x-auto whitespace-pre-wrap rounded-lg border p-2 font-mono text-[10px]"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {job.stdoutPreview}
              </pre>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
