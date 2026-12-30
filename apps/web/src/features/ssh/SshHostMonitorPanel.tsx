import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Container,
  Copy,
  FileText,
  HardDrive,
  Plug,
  RefreshCw,
  Server,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { UiInput, UiSelect } from '../../components/ui';
import { useI18n } from '../../i18n';
import { buildSshContainerLogPrompt, buildSshHostDiagnosePrompt } from './sshChatPrompts';
import { sshTransport } from './sshTransport';
import type {
  DeploymentProbeResult,
  HostMetrics,
  ReviewProposal,
  ServiceAction,
  SshHostAsset,
} from './sshTypes';

const QUICK_SERVICES = ['nginx', 'docker', 'sshd', 'postgresql', 'mysql', 'redis'] as const;
const AUTO_REFRESH_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: '关' },
  { value: 15, label: '15s' },
  { value: 30, label: '30s' },
];

export interface SshHostMonitorPanelProps {
  hosts: SshHostAsset[];
  initialHostId?: string | null;
  hideHostSelector?: boolean;
  onConnectHost?: (host: SshHostAsset) => Promise<void>;
  onAttachToChat?: (prompt: string) => void;
  onProposeReview: (
    hostIds: string[],
    title: string,
    command: string,
  ) => Promise<ReviewProposal | void>;
}

/** Filters pseudo/virtual filesystems so real disk mounts stand out cleanly. */
export function isVirtualMount(m: { filesystem: string; mountPoint: string }): boolean {
  const fs = (m.filesystem ?? '').trim().toLowerCase();
  const mp = (m.mountPoint ?? '').trim();
  if (/^(tmpfs|devtmpfs|udev|efivarfs|overlay|squashfs|nsfs|cgroup|cgroup2|shm|none)$/.test(fs)) {
    return true;
  }
  if (/^(\/dev|\/run|\/sys|\/proc|\/snap)(\/|$)/.test(mp) || mp === '/tmp') {
    return true;
  }
  return false;
}

/** Picks the right default system log path for RHEL/Alibaba vs Debian/Ubuntu hosts. */
export function defaultSystemLogPath(osPretty?: string): string {
  const s = (osPretty ?? '').toLowerCase();
  if (/(rhel|red hat|centos|alibaba|rocky|alma|fedora|anolis|amazon linux)/.test(s)) {
    return '/var/log/messages';
  }
  return '/var/log/syslog';
}

/** Maps 1-min load average relative to CPU core count into a health tone. */
export function loadHealthTone(load1: number, cpuCores: number): 'ok' | 'warn' | 'critical' {
  const ratio = cpuCores > 0 ? load1 / cpuCores : load1;
  if (ratio >= 1.0) return 'critical';
  if (ratio >= 0.7) return 'warn';
  return 'ok';
}

function formatUptime(secs: number): string {
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatClock(tsMs: number): string {
  const d = new Date(tsMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function parsePct(raw: string): number {
  const n = Number.parseFloat(raw.replace('%', ''));
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

export function SshHostMonitorPanel({
  hosts,
  initialHostId,
  hideHostSelector = false,
  onConnectHost,
  onAttachToChat,
  onProposeReview,
}: SshHostMonitorPanelProps) {
  const { t } = useI18n();
  const [selectedHostId, setSelectedHostId] = useState<string>(() => {
    if (initialHostId && hosts.some((h) => h.id === initialHostId)) return initialHostId;
    return hosts.find((h) => h.status === 'connected')?.id ?? hosts[0]?.id ?? '';
  });
  const [metrics, setMetrics] = useState<HostMetrics | null>(null);
  const [deploy, setDeploy] = useState<DeploymentProbeResult | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [autoRefreshSecs, setAutoRefreshSecs] = useState<number>(0);
  const [showAllMounts, setShowAllMounts] = useState(false);
  const [loading, setLoading] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const [logSource, setLogSource] = useState<'file' | 'systemd' | 'docker'>('file');
  const [logTarget, setLogTarget] = useState('/var/log/syslog');
  const [logGrep, setLogGrep] = useState('');
  const [logLines, setLogLines] = useState(80);
  const [logOutput, setLogOutput] = useState('');
  const [logBusy, setLogBusy] = useState(false);
  const [logCopied, setLogCopied] = useState(false);
  const logTargetDirtyRef = useRef(false);
  const logCardRef = useRef<HTMLDivElement>(null);

  const [serviceName, setServiceName] = useState('nginx');
  const [serviceOutput, setServiceOutput] = useState<string | null>(null);
  const [serviceBusy, setServiceBusy] = useState(false);

  useEffect(() => {
    if (initialHostId && hosts.some((h) => h.id === initialHostId)) {
      setSelectedHostId(initialHostId);
    } else if (!selectedHostId && hosts.length > 0) {
      setSelectedHostId(hosts.find((h) => h.status === 'connected')?.id ?? hosts[0].id);
    }
  }, [initialHostId, hosts, selectedHostId]);

  const activeHost = useMemo(
    () => hosts.find((h) => h.id === selectedHostId) ?? null,
    [hosts, selectedHostId],
  );
  const activeHostConnected = activeHost?.status === 'connected';

  const refreshProbe = useCallback(async (hid: string) => {
    if (!hid) return;
    setLoading(true);
    setErrMsg(null);
    try {
      const [m, d] = await Promise.all([
        sshTransport.collectMetrics(hid),
        sshTransport.probeContainers(hid),
      ]);
      setMetrics(m);
      setDeploy(d);
      setLastUpdatedAt(Date.now());
      if (!logTargetDirtyRef.current) {
        setLogTarget(defaultSystemLogPath(m.osPretty));
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  // Only re-probe when target host or its connection boolean changes (avoid SSE hosts array churn)
  useEffect(() => {
    if (selectedHostId && activeHostConnected) {
      void refreshProbe(selectedHostId);
    }
  }, [selectedHostId, activeHostConnected, refreshProbe]);

  // Optional periodic auto-refresh
  useEffect(() => {
    if (autoRefreshSecs <= 0 || !selectedHostId || !activeHostConnected) return;
    const timer = window.setInterval(() => {
      void refreshProbe(selectedHostId);
    }, autoRefreshSecs * 1000);
    return () => window.clearInterval(timer);
  }, [autoRefreshSecs, selectedHostId, activeHostConnected, refreshProbe]);

  const tailLogsFor = useCallback(
    async (
      source: 'file' | 'systemd' | 'docker',
      target: string,
      grep = logGrep,
      lines = logLines,
    ) => {
      if (!selectedHostId || !target.trim()) return;
      setLogBusy(true);
      setErrMsg(null);
      try {
        const out = await sshTransport.tailLogs({
          hostId: selectedHostId,
          source,
          target: target.trim(),
          lines,
          grep: grep.trim() || undefined,
        });
        setLogOutput(out || '(empty)');
      } catch (err) {
        setLogOutput(err instanceof Error ? err.message : String(err));
      } finally {
        setLogBusy(false);
      }
    },
    [selectedHostId, logGrep, logLines],
  );

  const handleTailLogs = () => void tailLogsFor(logSource, logTarget, logGrep, logLines);

  const handleInspectContainerLogs = (containerName: string) => {
    logTargetDirtyRef.current = true;
    setLogSource('docker');
    setLogTarget(containerName);
    logCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    void tailLogsFor('docker', containerName);
  };

  const handleServiceAction = async (action: ServiceAction) => {
    const clean = serviceName.trim();
    if (!selectedHostId || !clean) return;
    if (action !== 'status') {
      await onProposeReview(
        [selectedHostId],
        `Service ${action}: ${clean}`,
        `systemctl ${action} ${clean}`,
      );
      setServiceOutput(t('ssh.monitor.serviceSentReview'));
      return;
    }
    setServiceBusy(true);
    try {
      const res = await sshTransport.manageService(selectedHostId, clean, 'status');
      setServiceOutput(
        `exit ${res.exitCode} · ${res.durationMs}ms\n${res.stdout || res.stderr || '(no output)'}`,
      );
    } catch (err) {
      setServiceOutput(err instanceof Error ? err.message : String(err));
    } finally {
      setServiceBusy(false);
    }
  };

  const hostOptions = hosts.map((h) => ({
    value: h.id,
    label: `${h.name} (${h.status})`,
  }));

  const memPct =
    metrics && metrics.memTotalMb > 0
      ? Math.round((metrics.memUsedMb / metrics.memTotalMb) * 100)
      : 0;

  const realMounts = useMemo(
    () => (metrics ? metrics.diskMounts.filter((m) => !isVirtualMount(m)) : []),
    [metrics],
  );
  const visibleMounts = useMemo(() => {
    if (!metrics) return [];
    return showAllMounts || realMounts.length === 0 ? metrics.diskMounts : realMounts;
  }, [metrics, realMounts, showAllMounts]);

  const loadTone = metrics ? loadHealthTone(metrics.loadAvg[0], metrics.cpuCores) : 'ok';
  const loadTextClass =
    loadTone === 'critical'
      ? 'text-red-500'
      : loadTone === 'warn'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-emerald-600 dark:text-emerald-400';
  const loadDotClass =
    loadTone === 'critical'
      ? 'bg-red-500'
      : loadTone === 'warn'
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  const sysLogPath = defaultSystemLogPath(metrics?.osPretty);

  return (
    <div
      data-testid="ssh-monitor-panel"
      className="flex h-full min-h-0 flex-col gap-3.5 overflow-y-auto p-4 text-xs"
    >
      {/* Compact Telemetry Control Bar (no duplicate host dropdown inside Host Context) */}
      <div
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5"
        style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Activity className="h-4 w-4 text-emerald-500" />
          <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('ssh.monitor.title')}
          </span>
          {!hideHostSelector && (
            <div className="w-[220px]">
              <UiSelect
                variant="field"
                ariaLabel={t('ssh.monitor.selectHost')}
                value={selectedHostId}
                onChange={(val) => {
                  logTargetDirtyRef.current = false;
                  setSelectedHostId(val);
                }}
                options={
                  hostOptions.length > 0 ? hostOptions : [{ value: '', label: t('ssh.hosts.empty') }]
                }
              />
            </div>
          )}
          {lastUpdatedAt && (
            <span
              className="rounded-full px-2 py-0.5 font-mono text-[10.5px] tabular-nums"
              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
            >
              上次采集 {formatClock(lastUpdatedAt)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            data-testid="ssh-monitor-autorefresh"
            className="inline-flex items-center rounded-full border p-0.5 text-[10.5px]"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
            title="自动刷新间隔"
          >
            {AUTO_REFRESH_OPTIONS.map((opt) => {
              const active = autoRefreshSecs === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAutoRefreshSecs(opt.value)}
                  className="cursor-pointer rounded-full px-2 py-0.5 font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-surface)' : 'transparent',
                    color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {onAttachToChat && activeHost && (
            <button
              type="button"
              onClick={() =>
                onAttachToChat(
                  buildSshHostDiagnosePrompt(
                    activeHost,
                    metrics
                      ? `请结合当前实时指标（负载 ${metrics.loadAvg.map((v) => v.toFixed(2)).join(' ')}，内存 ${memPct}%，${metrics.cpuCores} 核）给出只读巡检结论与优化建议。`
                      : undefined,
                  ),
                )
              }
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-accent-primary)' }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI 巡检</span>
            </button>
          )}
          <button
            type="button"
            data-testid="ssh-monitor-refresh-btn"
            disabled={!selectedHostId || loading}
            onClick={() => void refreshProbe(selectedHostId)}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-45"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('ssh.monitor.refresh')}</span>
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-600 dark:text-amber-300">
          {errMsg}
        </div>
      )}

      {hosts.length === 0 ? (
        <div
          className="flex flex-col items-center gap-2 rounded-2xl border border-dashed py-14 text-center"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
        >
          <Server className="h-6 w-6 opacity-50" />
          <span>{t('ssh.monitor.noHost')}</span>
        </div>
      ) : activeHost && !activeHostConnected && !metrics ? (
        <div
          className="flex flex-col items-center gap-3 rounded-2xl border border-dashed py-14 text-center"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
        >
          <Server className="h-7 w-7 opacity-45" />
          <div className="space-y-0.5">
            <div className="text-[13px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {activeHost.name} 尚未连接
            </div>
            <div className="font-mono text-[11px]">
              {activeHost.username}@{activeHost.hostname}:{activeHost.port}
            </div>
          </div>
          {onConnectHost && (
            <button
              type="button"
              data-testid="ssh-monitor-connect-btn"
              disabled={connecting}
              onClick={() => {
                setConnecting(true);
                setErrMsg(null);
                void onConnectHost(activeHost)
                  .then(() => refreshProbe(activeHost.id))
                  .catch((e) => setErrMsg(e instanceof Error ? e.message : String(e)))
                  .finally(() => setConnecting(false));
              }}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plug className="h-3.5 w-3.5" />
              <span>{connecting ? '连接中...' : '立即连接并采集'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Metrics Card */}
          <div
            className="space-y-3 rounded-2xl border p-4"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              <HardDrive className="h-4 w-4 text-sky-500" />
              <span>{t('ssh.monitor.metrics')}</span>
            </div>
            {!metrics ? (
              <div className="py-6 text-center" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('ssh.monitor.hintConnect')}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div
                    className="rounded-xl border p-2.5"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
                  >
                    <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>OS</div>
                    <div
                      className="mt-0.5 truncate font-semibold"
                      style={{ color: 'var(--mo-fg-primary)' }}
                      title={metrics.osPretty}
                    >
                      {metrics.osPretty}
                    </div>
                  </div>
                  <div
                    className="rounded-xl border p-2.5"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
                  >
                    <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('ssh.monitor.uptime')}
                    </div>
                    <div
                      className="mt-0.5 font-mono font-semibold tabular-nums"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      {formatUptime(metrics.uptimeSecs)}
                    </div>
                  </div>
                  <div
                    className="rounded-xl border p-2.5"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
                  >
                    <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>CPU</div>
                    <div
                      className="mt-0.5 font-mono font-semibold tabular-nums"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      {metrics.cpuCores} cores
                    </div>
                  </div>
                  <div
                    className="rounded-xl border p-2.5"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
                  >
                    <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span>{t('ssh.monitor.load')}</span>
                      <span className={`h-1.5 w-1.5 rounded-full ${loadDotClass}`} />
                    </div>
                    <div className={`mt-0.5 font-mono font-semibold tabular-nums ${loadTextClass}`}>
                      {metrics.loadAvg.map((v) => v.toFixed(2)).join(' ')}
                    </div>
                  </div>
                </div>

                {/* Memory bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span style={{ color: 'var(--mo-fg-secondary)' }}>{t('ssh.monitor.memory')}</span>
                    <span className="font-mono tabular-nums" style={{ color: 'var(--mo-fg-primary)' }}>
                      {metrics.memUsedMb} / {metrics.memTotalMb} MiB ({memPct}%)
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-zinc-500/20">
                    <div
                      className={`h-full rounded-full transition-all ${memPct >= 85 ? 'bg-red-500' : memPct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                      style={{ width: `${memPct}%` }}
                    />
                  </div>
                </div>

                {/* Disk mounts (virtual filesystems filtered by default) */}
                <div className="space-y-2 pt-0.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                      磁盘挂载 ({visibleMounts.length})
                    </span>
                    {realMounts.length > 0 && realMounts.length < metrics.diskMounts.length && (
                      <button
                        type="button"
                        data-testid="ssh-monitor-toggle-mounts"
                        onClick={() => setShowAllMounts((v) => !v)}
                        className="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] hover:bg-[var(--mo-bg-hover)]"
                        style={{ color: 'var(--mo-accent-primary)' }}
                      >
                        {showAllMounts
                          ? `仅看真实磁盘 (${realMounts.length})`
                          : `显示全部挂载 (${metrics.diskMounts.length})`}
                      </button>
                    )}
                  </div>
                  <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                    {visibleMounts.map((d) => {
                      const pct = parsePct(d.usePct);
                      return (
                        <div key={`${d.filesystem}-${d.mountPoint}`} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span
                              className="truncate font-mono"
                              style={{ color: 'var(--mo-fg-primary)' }}
                              title={`${d.filesystem} -> ${d.mountPoint}`}
                            >
                              {d.mountPoint}
                            </span>
                            <span
                              className="shrink-0 font-mono text-[10.5px] tabular-nums"
                              style={{ color: 'var(--mo-fg-muted)' }}
                            >
                              {d.used} / {d.size} ({d.usePct})
                            </span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-zinc-500/20">
                            <div
                              className={`h-full rounded-full transition-all ${pct >= 90 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-sky-500'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Containers + Service Control */}
          <div className="flex flex-col gap-4">
            <div
              className="space-y-2.5 rounded-2xl border p-4"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div
                className="flex items-center justify-between gap-2 font-semibold"
                style={{ color: 'var(--mo-fg-primary)' }}
              >
                <span className="flex items-center gap-2">
                  <Container className="h-4 w-4 text-violet-500" />
                  <span>{t('ssh.monitor.containers')}</span>
                </span>
                {deploy && (
                  <span
                    className="font-mono text-[10px] font-normal"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    Docker: {deploy.dockerAvailable ? 'ON' : 'OFF'} · K8s:{' '}
                    {deploy.kubectlAvailable ? 'ON' : 'OFF'}
                  </span>
                )}
              </div>
              {!deploy || (deploy.containers.length === 0 && !deploy.rawK8sPods) ? (
                <div className="py-4 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('ssh.monitor.noContainers')}
                </div>
              ) : (
                <div className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
                  {deploy.containers.map((c) => {
                    const isUp = /^up\b/i.test(c.status);
                    return (
                      <div
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 font-mono text-[10.5px]"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-composer-bg)',
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${isUp ? 'bg-emerald-500' : 'bg-amber-500'}`}
                            />
                            <span
                              className="truncate font-semibold"
                              style={{ color: 'var(--mo-fg-primary)' }}
                              title={c.name}
                            >
                              {c.name}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 truncate text-[10px] opacity-70">
                            <span className="truncate">{c.image}</span>
                            <span className={isUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                              {c.status}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1 font-sans">
                          <button
                            type="button"
                            data-testid="ssh-monitor-container-logs"
                            onClick={() => handleInspectContainerLogs(c.name)}
                            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[10.5px]"
                            style={{
                              borderColor: 'var(--mo-border-default)',
                              backgroundColor: 'var(--mo-bg-surface)',
                              color: 'var(--mo-fg-primary)',
                            }}
                          >
                            <FileText className="h-3 w-3" />
                            <span>看日志</span>
                          </button>
                          {onAttachToChat && (
                            <button
                              type="button"
                              onClick={() =>
                                onAttachToChat(
                                  buildSshContainerLogPrompt({
                                    title: `Docker · ${c.name} (${activeHost?.name ?? selectedHostId})`,
                                    output: `Image: ${c.image}\nStatus: ${c.status}\nPorts: ${c.ports || '-'}`,
                                  }),
                                )
                              }
                              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[10.5px]"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                backgroundColor: 'var(--mo-bg-surface)',
                                color: 'var(--mo-accent-primary)',
                              }}
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>AI 排查</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {deploy.rawK8sPods && (
                    <pre
                      className="whitespace-pre-wrap rounded-lg border p-2 font-mono text-[10px]"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      {deploy.rawK8sPods}
                    </pre>
                  )}
                </div>
              )}
            </div>

            <div
              className="space-y-2.5 rounded-2xl border p-4"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                <ShieldAlert className="h-4 w-4 text-amber-500" />
                <span>{t('ssh.monitor.services')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_SERVICES.map((svc) => {
                  const active = serviceName.trim() === svc;
                  return (
                    <button
                      key={svc}
                      type="button"
                      onClick={() => setServiceName(svc)}
                      className="cursor-pointer rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] transition-colors"
                      style={{
                        borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                        backgroundColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-bg-canvas)',
                        color: active ? '#ffffff' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      {svc}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <UiInput
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder="nginx"
                  className="h-8 min-w-[100px] flex-1 font-mono"
                />
                <button
                  type="button"
                  disabled={!selectedHostId || serviceBusy}
                  onClick={() => void handleServiceAction('status')}
                  className="mo-hover h-8 cursor-pointer rounded-full border px-3 text-[11px] font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                >
                  Status
                </button>
                <button
                  type="button"
                  data-testid="ssh-monitor-service-start"
                  disabled={!selectedHostId}
                  onClick={() => void handleServiceAction('start')}
                  className="h-8 cursor-pointer rounded-full bg-emerald-500/20 px-3 text-[11px] font-medium text-emerald-700 hover:bg-emerald-500/30 dark:text-emerald-300"
                >
                  Start
                </button>
                <button
                  type="button"
                  disabled={!selectedHostId}
                  onClick={() => void handleServiceAction('restart')}
                  className="h-8 cursor-pointer rounded-full bg-amber-500/20 px-3 text-[11px] font-medium text-amber-600 hover:bg-amber-500/30 dark:text-amber-300"
                >
                  Restart
                </button>
                <button
                  type="button"
                  disabled={!selectedHostId}
                  onClick={() => void handleServiceAction('stop')}
                  className="h-8 cursor-pointer rounded-full border border-red-500/40 bg-red-500/10 px-3 text-[11px] font-medium text-red-500 hover:bg-red-500/20"
                >
                  Stop
                </button>
              </div>
              {serviceOutput && (
                <pre
                  className="max-h-28 overflow-auto whitespace-pre-wrap rounded-xl border p-2.5 font-mono text-[10.5px]"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                >
                  {serviceOutput}
                </pre>
              )}
            </div>
          </div>

          {/* Log Tailer (Full width, compact single-row form + smart presets) */}
          <div
            ref={logCardRef}
            className="space-y-2.5 rounded-2xl border p-4 lg:col-span-2"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                <FileText className="h-4 w-4 text-emerald-500" />
                <span>{t('ssh.monitor.logs')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                <button
                  type="button"
                  onClick={() => {
                    logTargetDirtyRef.current = true;
                    setLogSource('file');
                    setLogTarget(sysLogPath);
                    void tailLogsFor('file', sysLogPath);
                  }}
                  className="mo-hover cursor-pointer rounded-full border px-2 py-0.5"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  系统日志 ({sysLogPath.split('/').pop()})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    logTargetDirtyRef.current = true;
                    setLogSource('file');
                    setLogTarget('/var/log/nginx/error.log');
                    void tailLogsFor('file', '/var/log/nginx/error.log');
                  }}
                  className="mo-hover cursor-pointer rounded-full border px-2 py-0.5"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  Nginx 错误
                </button>
                <button
                  type="button"
                  onClick={() => {
                    logTargetDirtyRef.current = true;
                    setLogSource('systemd');
                    setLogTarget('docker');
                    void tailLogsFor('systemd', 'docker');
                  }}
                  className="mo-hover cursor-pointer rounded-full border px-2 py-0.5"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  Systemd: docker
                </button>
                {deploy?.containers.slice(0, 3).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleInspectContainerLogs(c.name)}
                    className="mo-hover max-w-[160px] cursor-pointer truncate rounded-full border px-2 py-0.5 font-mono"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    容器: {c.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
              <div className="w-[110px] shrink-0">
                <UiSelect
                  variant="field"
                  ariaLabel="Log source"
                  value={logSource}
                  onChange={(v) => setLogSource(v as 'file' | 'systemd' | 'docker')}
                  options={[
                    { value: 'file', label: 'File' },
                    { value: 'systemd', label: 'Systemd' },
                    { value: 'docker', label: 'Docker' },
                  ]}
                />
              </div>
              <UiInput
                value={logTarget}
                onChange={(e) => {
                  logTargetDirtyRef.current = true;
                  setLogTarget(e.target.value);
                }}
                placeholder={sysLogPath}
                className="h-8 min-w-[180px] flex-1 font-mono"
              />
              <UiInput
                value={logGrep}
                onChange={(e) => setLogGrep(e.target.value)}
                placeholder="grep (optional)"
                className="h-8 w-[160px] shrink-0 font-mono"
              />
              <div className="w-[90px] shrink-0">
                <UiSelect
                  variant="field"
                  ariaLabel="Tail lines"
                  value={String(logLines)}
                  onChange={(v) => setLogLines(Number(v) || 80)}
                  options={[
                    { value: '80', label: '80 行' },
                    { value: '200', label: '200 行' },
                    { value: '500', label: '500 行' },
                  ]}
                />
              </div>
              <button
                type="button"
                disabled={!selectedHostId || logBusy}
                onClick={handleTailLogs}
                className="h-8 shrink-0 cursor-pointer rounded-full px-4 text-[11px] font-medium disabled:opacity-45"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                {logBusy ? '拉取中...' : t('ssh.monitor.tailBtn')}
              </button>
            </div>

            {logOutput && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(logOutput).then(() => {
                        setLogCopied(true);
                        window.setTimeout(() => setLogCopied(false), 1500);
                      });
                    }}
                    className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[10.5px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {logCopied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    <span>{logCopied ? '已复制' : '复制'}</span>
                  </button>
                  {onAttachToChat && (
                    <button
                      type="button"
                      data-testid="ssh-monitor-log-ai"
                      onClick={() =>
                        onAttachToChat(
                          buildSshContainerLogPrompt({
                            title: `${logSource} · ${logTarget} (${activeHost?.name ?? selectedHostId})`,
                            output: logOutput.slice(0, 6000),
                          }),
                        )
                      }
                      className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[10.5px]"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-accent-primary)',
                      }}
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>AI 分析日志</span>
                    </button>
                  )}
                </div>
                <pre
                  className="max-h-60 overflow-auto whitespace-pre-wrap rounded-xl border p-3 font-mono text-[10.5px] leading-relaxed"
                  style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                >
                  {logOutput}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
