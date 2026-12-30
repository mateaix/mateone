import { useCallback, useEffect, useState } from 'react';
import {
  Box,
  FileText,
  Loader2,
  Play,
  RefreshCw,
  RotateCw,
  Sparkles,
  Square,
} from 'lucide-react';
import { buildSshContainerLogPrompt } from '../ssh/sshChatPrompts';
import {
  getDockerOverview,
  getK8sOverview,
  getK8sPodLogs,
  runDockerAction,
  type DockerOverviewResponse,
  type K8sOverviewResponse,
} from './workbenchApi';

export function OpsContainersPanel({
  onAttachToChat,
}: {
  onAttachToChat?: (prompt: string) => void;
} = {}) {
  const [subTab, setSubTab] = useState<'docker' | 'k8s'>('docker');
  const [docker, setDocker] = useState<DockerOverviewResponse | null>(null);
  const [k8s, setK8s] = useState<K8sOverviewResponse | null>(null);
  const [k8sNs, setK8sNs] = useState('all');
  const [busy, setBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [logTitle, setLogTitle] = useState<string | null>(null);
  const [logOutput, setLogOutput] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const loadDocker = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setDocker(await getDockerOverview());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const loadK8s = useCallback(async (ns = k8sNs) => {
    setBusy(true);
    setError(null);
    try {
      setK8s(await getK8sOverview(ns));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [k8sNs]);

  useEffect(() => {
    if (subTab === 'docker') void loadDocker();
    else void loadK8s(k8sNs);
  }, [subTab, k8sNs, loadDocker, loadK8s]);

  const handleDockerAction = async (
    id: string,
    name: string,
    action: 'start' | 'stop' | 'restart' | 'logs',
  ) => {
    setActionBusyId(id);
    setError(null);
    try {
      const res = await runDockerAction(id, action, 200);
      if (!res.ok) {
        setError(res.error || `Docker ${action} failed`);
      } else if (action === 'logs') {
        setLogTitle(`Docker · ${name}`);
        setLogOutput(res.output || '(无日志输出)');
      } else {
        await loadDocker();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setActionBusyId(null);
    }
  };

  const handleK8sLogs = async (ns: string, pod: string) => {
    setActionBusyId(`${ns}/${pod}`);
    setError(null);
    try {
      const res = await getK8sPodLogs(ns, pod, 200);
      setLogTitle(`K8s · ${ns}/${pod}`);
      setLogOutput(res.output || '(无日志输出)');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <div className="space-y-3 p-4 text-xs" data-testid="ops-containers-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-lg border p-0.5"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <button
            type="button"
            onClick={() => setSubTab('docker')}
            className="cursor-pointer rounded-md px-3 py-1 font-medium"
            style={{
              backgroundColor: subTab === 'docker' ? 'var(--mo-bg-elevated)' : 'transparent',
              color: subTab === 'docker' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
            }}
          >
            Docker & Compose
          </button>
          <button
            type="button"
            onClick={() => setSubTab('k8s')}
            className="cursor-pointer rounded-md px-3 py-1 font-medium"
            style={{
              backgroundColor: subTab === 'k8s' ? 'var(--mo-bg-elevated)' : 'transparent',
              color: subTab === 'k8s' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
            }}
          >
            Kubernetes
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'k8s' && k8s?.namespaces && k8s.namespaces.length > 0 && (
            <select
              value={k8sNs}
              onChange={(e) => setK8sNs(e.target.value)}
              className="rounded-lg border px-2.5 py-1 outline-none"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <option value="all">全部 Namespace</option>
              {k8s.namespaces.map((ns) => (
                <option key={ns} value={ns}>
                  {ns}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => (subTab === 'docker' ? void loadDocker() : void loadK8s(k8sNs))}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 hover:bg-[var(--mo-bg-hover)]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} /> 刷新
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-red-500">
          {error}
        </div>
      )}

      {subTab === 'docker' && docker && !docker.available && (
        <div
          className="rounded-xl border border-dashed px-4 py-8 text-center"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
        >
          <Box className="mx-auto mb-2 h-6 w-6 opacity-50" />
          <div className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            Docker Daemon 当前不可用
          </div>
          <p className="mt-1 font-mono text-[11px] opacity-80">{docker.reason}</p>
        </div>
      )}

      {subTab === 'docker' && docker?.available && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="font-semibold" style={{ color: 'var(--mo-fg-secondary)' }}>
              容器（{docker.containers.length}）
            </div>
            {docker.containers.length === 0 ? (
              <div className="opacity-60">暂无容器。</div>
            ) : (
              docker.containers.map((c) => {
                const cid = c.ID || c.Names || '';
                const name = c.Names || cid;
                const running = String(c.State || '').toLowerCase() === 'running';
                return (
                  <div
                    key={cid}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-mono font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        <span>{name}</span>
                        <span
                          className={`rounded px-1.5 py-0.2 text-[10px] ${
                            running
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                              : 'bg-black/5 text-slate-500 dark:bg-white/10'
                          }`}
                        >
                          {c.State || c.Status}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {c.Image} {c.Ports ? `· ${c.Ports}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={actionBusyId === cid}
                        onClick={() => void handleDockerAction(cid, name, 'start')}
                        className="cursor-pointer rounded-md border px-2 py-1 hover:bg-[var(--mo-bg-hover)] disabled:opacity-50"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                        title="启动"
                      >
                        <Play className="h-3 w-3 text-emerald-500" />
                      </button>
                      <button
                        type="button"
                        disabled={actionBusyId === cid}
                        onClick={() => void handleDockerAction(cid, name, 'stop')}
                        className="cursor-pointer rounded-md border px-2 py-1 hover:bg-[var(--mo-bg-hover)] disabled:opacity-50"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                        title="停止"
                      >
                        <Square className="h-3 w-3 text-red-500" />
                      </button>
                      <button
                        type="button"
                        disabled={actionBusyId === cid}
                        onClick={() => void handleDockerAction(cid, name, 'restart')}
                        className="cursor-pointer rounded-md border px-2 py-1 hover:bg-[var(--mo-bg-hover)] disabled:opacity-50"
                        style={{ borderColor: 'var(--mo-border-default)' }}
                        title="重启"
                      >
                        <RotateCw className="h-3 w-3 text-amber-500" />
                      </button>
                      <button
                        type="button"
                        disabled={actionBusyId === cid}
                        onClick={() => void handleDockerAction(cid, name, 'logs')}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 hover:bg-[var(--mo-bg-hover)] disabled:opacity-50"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                      >
                        <FileText className="h-3 w-3" /> 日志
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {docker.composeStacks.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-semibold" style={{ color: 'var(--mo-fg-secondary)' }}>
                Compose 栈（{docker.composeStacks.length}）
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {docker.composeStacks.map((st, idx) => (
                  <div
                    key={st.Name ?? idx}
                    className="rounded-lg border p-2.5 font-mono text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                  >
                    <div className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {st.Name} · <span className="text-emerald-500">{st.Status}</span>
                    </div>
                    <div className="truncate opacity-70">{st.ConfigFiles}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {docker.images.length > 0 && (
            <div className="space-y-1">
              <div className="font-semibold" style={{ color: 'var(--mo-fg-secondary)' }}>
                镜像（{docker.images.length}）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {docker.images.slice(0, 20).map((img, i) => (
                  <span
                    key={img.ID ?? i}
                    className="rounded-md border px-2 py-0.5 font-mono text-[10.5px]"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {img.Repository}:{img.Tag} ({img.Size})
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'k8s' && k8s && !k8s.available && (
        <div
          className="rounded-xl border border-dashed px-4 py-8 text-center"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
        >
          <div className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            Kubernetes 集群不可用或未配置 kubeconfig
          </div>
          <p className="mt-1 font-mono text-[11px] opacity-80">{k8s.reason}</p>
        </div>
      )}

      {subTab === 'k8s' && k8s?.available && (
        <div className="space-y-3">
          <div className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            Context: <span className="font-semibold text-blue-500">{k8s.context}</span> · Pods ({k8s.pods.length}) · Deployments ({k8s.deployments.length})
          </div>
          <div className="space-y-1.5">
            {k8s.pods.map((p) => (
              <div
                key={`${p.namespace}/${p.name}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 font-mono text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
              >
                <div className="min-w-0">
                  <span className="mr-2 rounded bg-black/5 px-1.5 py-0.2 text-[10px] dark:bg-white/10">
                    {p.namespace}
                  </span>
                  <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {p.name}
                  </span>
                  <span className="ml-2 opacity-70">
                    {p.phase} · 重启 {p.restarts}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={actionBusyId === `${p.namespace}/${p.name}`}
                  onClick={() => void handleK8sLogs(p.namespace, p.name)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 hover:bg-[var(--mo-bg-hover)]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  {actionBusyId === `${p.namespace}/${p.name}` ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <FileText className="h-3 w-3" />
                  )}
                  日志
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {logTitle && (
        <div
          className="space-y-1.5 rounded-xl border p-3"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {logTitle}
            </span>
            <div className="flex items-center gap-2">
              {onAttachToChat && logOutput && (
                <button
                  type="button"
                  data-testid="ops-containers-ask-ai"
                  onClick={() =>
                    onAttachToChat(
                      buildSshContainerLogPrompt({ title: logTitle, output: logOutput }),
                    )
                  }
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-accent-primary)',
                  }}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>交给 AI 归因</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setLogTitle(null)}
                className="cursor-pointer opacity-60 hover:opacity-100"
              >
                关闭
              </button>
            </div>
          </div>
          <pre
            className="max-h-72 overflow-auto rounded-lg border p-2.5 font-mono text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
          >
            {logOutput}
          </pre>
        </div>
      )}
    </div>
  );
}
