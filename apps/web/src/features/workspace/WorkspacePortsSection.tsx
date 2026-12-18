import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Lock,
  Power,
  RefreshCw,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  fetchWorkspacePorts,
  killWorkspacePort,
  type WorkspacePortEntry,
} from '../../lib/engineeringApi';
import { copyTextToClipboard } from '../../lib/clipboard';

export function filterWorkspacePorts(
  ports: WorkspacePortEntry[],
  workspaceOnly: boolean,
): WorkspacePortEntry[] {
  const filtered = workspaceOnly ? ports.filter((p) => p.inWorkspace) : ports;
  return [...filtered].sort((a, b) => {
    if (a.inWorkspace !== b.inWorkspace) return a.inWorkspace ? -1 : 1;
    if (a.isMateone !== b.isMateone) return a.isMateone ? 1 : -1;
    return a.port - b.port;
  });
}

export function WorkspacePortsSection({
  workspaceRoot,
  defaultCollapsed = false,
}: {
  workspaceRoot: string;
  defaultCollapsed?: boolean;
}) {
  const { t } = useI18n();
  const [ports, setPorts] = useState<WorkspacePortEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspaceOnly, setWorkspaceOnly] = useState(false);
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmKill, setConfirmKill] = useState<{ pid: number; port: number } | null>(null);
  const [killingKey, setKillingKey] = useState<string | null>(null);
  const scanReqIdRef = useRef(0);

  useEffect(() => {
    setConfirmKill(null);
    setWorkspaceOnly(false);
  }, [workspaceRoot]);

  const loadPorts = useCallback(async () => {
    const reqId = ++scanReqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWorkspacePorts(workspaceRoot);
      if (scanReqIdRef.current === reqId) {
        setPorts(Array.isArray(res.ports) ? res.ports : []);
      }
    } catch (err) {
      if (scanReqIdRef.current === reqId) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (scanReqIdRef.current === reqId) {
        setLoading(false);
      }
    }
  }, [workspaceRoot]);

  useEffect(() => {
    if (collapsed) return;
    void loadPorts();
  }, [collapsed, loadPorts]);

  const workspaceCount = useMemo(
    () => ports.filter((p) => p.inWorkspace).length,
    [ports],
  );
  const visiblePorts = useMemo(
    () => filterWorkspacePorts(ports, workspaceOnly),
    [ports, workspaceOnly],
  );

  const handleCopy = async (entry: WorkspacePortEntry) => {
    const ok = await copyTextToClipboard(entry.url);
    if (!ok) return;
    const key = `${entry.pid}:${entry.port}`;
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  const handleKill = async (entry: WorkspacePortEntry) => {
    const key = `${entry.pid}:${entry.port}`;
    if (!confirmKill || confirmKill.pid !== entry.pid || confirmKill.port !== entry.port) {
      setConfirmKill({ pid: entry.pid, port: entry.port });
      return;
    }
    setKillingKey(key);
    setError(null);
    try {
      await killWorkspacePort(entry.pid, entry.port);
      setConfirmKill(null);
      await loadPorts();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setKillingKey(null);
    }
  };

  return (
    <div
      data-testid="workspace-ports-section"
      className="rounded-xl border p-2.5 text-xs"
      style={{
        backgroundColor: 'var(--mo-bg-canvas)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex cursor-pointer items-center gap-1.5 text-left font-medium"
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          <Globe className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
          <span>{t('workspace.ports.title')}</span>
          <span
            className="rounded-full px-1.5 py-0.5 font-mono text-[10px]"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {workspaceCount > 0 ? `${workspaceCount}/${ports.length}` : ports.length}
          </span>
        </button>

        {!collapsed && (
          <div className="flex items-center gap-1">
            {(workspaceCount > 0 || workspaceOnly) && (
              <button
                type="button"
                data-testid="workspace-ports-filter-btn"
                onClick={() => setWorkspaceOnly((v) => !v)}
                className="cursor-pointer rounded-md border px-1.5 py-0.5 text-[10px]"
                style={{
                  borderColor: workspaceOnly
                    ? 'var(--mo-composer-border-focus)'
                    : 'var(--mo-border-default)',
                  backgroundColor: workspaceOnly ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: workspaceOnly ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {t('workspace.ports.workspaceOnly')}
              </button>
            )}
            <button
              type="button"
              data-testid="workspace-ports-refresh-btn"
              disabled={loading}
              onClick={() => void loadPorts()}
              title={t('common.refresh')}
              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border disabled:opacity-50"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}
      </div>

      {!collapsed && (
        <div className="mt-2 space-y-1.5">
          {error && (
            <div className="rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] text-red-400">
              {error}
            </div>
          )}

          {visiblePorts.length === 0 ? (
            <div
              className="py-2 text-center text-[11px]"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              {loading ? t('workspace.ports.scanning') : t('workspace.ports.empty')}
            </div>
          ) : (
            <div className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
              {visiblePorts.map((entry) => {
                const key = `${entry.pid}:${entry.port}`;
                const isConfirming =
                  confirmKill?.pid === entry.pid && confirmKill?.port === entry.port;
                const isCopied = copiedKey === key;
                const isKilling = killingKey === key;

                return (
                  <div
                    key={key}
                    data-testid={`workspace-port-row-${entry.port}`}
                    className="flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                    title={entry.command}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <a
                          href={entry.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold hover:underline"
                          style={{ color: 'var(--mo-fg-primary)' }}
                        >
                          <span>:{entry.port}</span>
                          <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                        </a>
                        <span
                          className="truncate text-[11px]"
                          style={{ color: 'var(--mo-fg-secondary)' }}
                        >
                          {entry.processName}
                        </span>
                        {entry.inWorkspace && (
                          <span className="rounded bg-emerald-500/15 px-1 py-0.5 text-[9px] font-medium text-emerald-500">
                            {t('workspace.ports.badgeWorkspace')}
                          </span>
                        )}
                        {entry.isMateone && (
                          <span
                            className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-medium"
                            style={{
                              backgroundColor: 'var(--mo-bg-elevated)',
                              color: 'var(--mo-fg-muted)',
                            }}
                          >
                            <Lock className="h-2.5 w-2.5" />
                            <span>{t('workspace.ports.badgeCore')}</span>
                          </span>
                        )}
                      </div>
                      <div
                        className="truncate font-mono text-[10px]"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        PID {entry.pid} · {entry.url}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleCopy(entry)}
                        title={t('workspace.ports.copyUrl')}
                        className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          color: isCopied ? '#22c55e' : 'var(--mo-fg-muted)',
                        }}
                      >
                        {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      </button>

                      {!entry.isMateone && (
                        isConfirming ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setConfirmKill(null)}
                              className="cursor-pointer rounded border px-1.5 py-0.5 text-[10px]"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                            >
                              {t('common.cancel')}
                            </button>
                            <button
                              type="button"
                              disabled={isKilling}
                              onClick={() => void handleKill(entry)}
                              data-testid={`workspace-port-kill-confirm-${entry.port}`}
                              className="cursor-pointer rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-medium text-white disabled:opacity-50"
                            >
                              {t('workspace.ports.killConfirm')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isKilling}
                            onClick={() => void handleKill(entry)}
                            data-testid={`workspace-port-kill-${entry.port}`}
                            title={t('workspace.ports.kill')}
                            className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border text-red-400 disabled:opacity-50"
                            style={{ borderColor: 'var(--mo-border-default)' }}
                          >
                            <Power className="h-3 w-3" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
