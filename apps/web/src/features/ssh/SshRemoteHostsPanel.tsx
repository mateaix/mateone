import { useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { HostConnectionStatus, SshHostAsset } from './sshTypes';

export interface SshRemoteHostsPanelProps {
  hosts: SshHostAsset[];
  configWarnings: string[];
  syncing: boolean;
  onSyncLocal: () => Promise<void>;
  onOpenKeys: () => void;
  onAddHost: () => void;
  onEditHost: (host: SshHostAsset) => void;
  onDeleteHost: (hostId: string) => void;
  onConnect: (host: SshHostAsset) => Promise<void>;
  onDisconnect: (hostId: string) => Promise<void>;
  onToggleAutoConnect: (host: SshHostAsset, next: boolean) => Promise<void>;
  onOpenTerminal: (host: SshHostAsset) => void;
  onOpenSftp: (host: SshHostAsset) => void;
  onOpenMonitor: (host: SshHostAsset) => void;
  onEnterHost?: (host: SshHostAsset) => void;
  onAskAiHost?: (host: SshHostAsset) => void;
}

function statusMeta(status: HostConnectionStatus): { dotClass: string; labelKey: string } {
  switch (status) {
    case 'connected':
      return { dotClass: 'bg-emerald-500', labelKey: 'ssh.remote.statusConnected' };
    case 'connecting':
    case 'reconnecting':
      return { dotClass: 'bg-amber-400 animate-pulse', labelKey: 'ssh.remote.statusConnecting' };
    case 'error':
      return { dotClass: 'bg-red-500', labelKey: 'ssh.remote.statusError' };
    default:
      return { dotClass: 'bg-zinc-400/70', labelKey: 'ssh.remote.statusDisconnected' };
  }
}

export function SshRemoteHostsPanel({
  hosts,
  configWarnings,
  syncing,
  onSyncLocal,
  onOpenKeys,
  onAddHost,
  onEditHost,
  onDeleteHost,
  onConnect,
  onDisconnect,
  onToggleAutoConnect,
  onOpenTerminal,
  onOpenSftp,
  onOpenMonitor,
  onEnterHost,
  onAskAiHost,
}: SshRemoteHostsPanelProps) {
  const { t } = useI18n();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const handleDeleteClick = (hostId: string) => {
    if (confirmDeleteId === hostId) {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      setConfirmDeleteId(null);
      onDeleteHost(hostId);
      return;
    }
    setConfirmDeleteId(hostId);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setConfirmDeleteId((cur) => (cur === hostId ? null : cur));
    }, 4000);
  };

  return (
    <div data-testid="ssh-remote-hosts-panel" className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
      {/* Remote Hosts Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('ssh.remote.title')}
            </h2>
            <span className="rounded-full px-2 py-0.5 font-mono text-[11px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}>
              {hosts.length}
            </span>
          </div>
          <p className="text-[11.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
            选择或连接任意主机后，自动展开该主机的终端、SFTP 文件与监控菜单
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="ssh-sync-local-btn"
            disabled={syncing}
            onClick={() => void onSyncLocal()}
            title={t('ssh.remote.reloadConfig')}
            aria-label={t('ssh.remote.reloadConfig')}
            className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border disabled:opacity-50"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            data-testid="ssh-manage-keys-btn"
            onClick={onOpenKeys}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>{t('ssh.remote.manageKeys')}</span>
          </button>
          <button
            type="button"
            data-testid="ssh-remote-add-btn"
            onClick={onAddHost}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('ssh.remote.add')}</span>
          </button>
        </div>
      </div>

      {/* Config Warning Banner */}
      {configWarnings.length > 0 && (
        <div
          className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300"
        >
          <button
            type="button"
            onClick={() => setWarningsOpen((v) => !v)}
            className="flex w-full cursor-pointer items-center gap-2 text-left font-medium"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="flex-1">{t('ssh.remote.configWarning', { count: configWarnings.length })}</span>
            {warningsOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {warningsOpen && (
            <ul className="mt-2 list-disc space-y-0.5 pl-6 font-mono text-[11px] opacity-90">
              {configWarnings.slice(0, 10).map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Host List Card */}
      {hosts.length === 0 ? (
        <div
          className="flex flex-col items-center gap-3 rounded-2xl border border-dashed py-16 text-center text-xs"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
        >
          <Server className="h-7 w-7 opacity-45" />
          <span>{t('ssh.remote.empty')}</span>
        </div>
      ) : (
        <div
          className="divide-y overflow-hidden rounded-2xl border"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          {hosts.map((host) => {
            const st = statusMeta(host.status);
            const isExpanded = expandedId === host.id;
            const isConnected = host.status === 'connected';
            const isBusy = busyId === host.id;
            const isFromConfig = host.source === 'ssh_config';
            const jumpHostName = host.jumpHostId
              ? hosts.find((h) => h.id === host.jumpHostId)?.name ?? host.jumpHostId
              : null;

            return (
              <div
                key={host.id}
                data-testid="ssh-remote-host-row"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : host.id)}
                    aria-label={isExpanded ? 'Collapse' : 'Expand'}
                    className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded opacity-60 hover:opacity-100"
                    style={{ color: 'var(--mo-fg-secondary)' }}
                  >
                    {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>

                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (isConnected) {
                        (onEnterHost ?? onOpenTerminal)(host);
                      } else {
                        setBusyId(host.id);
                        void onConnect(host).finally(() => setBusyId(null));
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (isConnected) {
                          (onEnterHost ?? onOpenTerminal)(host);
                        } else {
                          setBusyId(host.id);
                          void onConnect(host).finally(() => setBusyId(null));
                        }
                      }
                    }}
                    className="flex min-w-0 flex-1 basis-56 cursor-pointer items-center gap-3 rounded-lg transition-colors"
                  >
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                      style={{
                        backgroundColor: 'var(--mo-bg-canvas)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      <Server className="h-4 w-4" />
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13.5px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                          {host.name}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          <span className={`h-1.5 w-1.5 rounded-full ${st.dotClass}`} />
                          <span>{t(st.labelKey)}</span>
                        </span>
                      </div>
                      <span
                        className={`text-xs ${host.status === 'error' ? 'text-red-500 break-words' : 'truncate font-mono'}`}
                        style={host.status === 'error' ? undefined : { color: 'var(--mo-fg-secondary)' }}
                      >
                        {host.status === 'error' && host.lastError
                          ? host.lastError
                          : `${host.username}@${host.hostname}:${host.port}${jumpHostName ? ` · via ${jumpHostName}` : ''}`}
                      </span>
                      {isFromConfig && (
                        <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('ssh.remote.fromSshConfig')}
                        </span>
                      )}
                      {host.authMethod === 'agent' && (
                        <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {t('ssh.remote.agentHint')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right Action Cluster */}
                  <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(host.autoConnect)}
                      aria-label={t('ssh.remote.autoConnect')}
                      disabled={isBusy}
                      onClick={() => {
                        setBusyId(host.id);
                        void onToggleAutoConnect(host, !host.autoConnect).finally(() => setBusyId(null));
                      }}
                      className="inline-flex cursor-pointer items-center gap-2 text-xs disabled:opacity-50"
                      style={{ color: 'var(--mo-fg-secondary)' }}
                    >
                      <span>{t('ssh.remote.autoConnect')}</span>
                      <span
                        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                          host.autoConnect ? 'bg-emerald-500' : 'bg-zinc-400/50'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                            host.autoConnect ? 'translate-x-4' : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                    </button>

                    {isConnected ? (
                      <>
                        <button
                          type="button"
                          data-testid="ssh-remote-enter-btn"
                          onClick={() => (onEnterHost ?? onOpenTerminal)(host)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
                          style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                        >
                          <span>进入主机</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setBusyId(host.id);
                            void onDisconnect(host.id).finally(() => setBusyId(null));
                          }}
                          className="mo-hover inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-medium disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--mo-bg-canvas)',
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-secondary)',
                          }}
                        >
                          {t('ssh.hosts.disconnect')}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-testid="ssh-remote-connect-btn"
                        disabled={isBusy}
                        onClick={() => {
                          setBusyId(host.id);
                          void onConnect(host).finally(() => setBusyId(null));
                        }}
                        className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--mo-bg-canvas)',
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        {isBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>{isBusy ? '连接中...' : '连接并进入'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onEditHost(host)}
                      title={t('ssh.hosts.edit')}
                      aria-label={t('ssh.hosts.edit')}
                      className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg opacity-75 hover:opacity-100"
                      style={{ color: 'var(--mo-fg-secondary)' }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    {!isFromConfig && (
                      <button
                        type="button"
                        onClick={() => handleDeleteClick(host.id)}
                        title={confirmDeleteId === host.id ? t('ssh.hosts.confirmDelete') : t('ssh.hosts.delete')}
                        aria-label={confirmDeleteId === host.id ? t('ssh.hosts.confirmDelete') : t('ssh.hosts.delete')}
                        className={`inline-flex h-8 cursor-pointer items-center justify-center rounded-lg px-2 text-[11px] font-medium ${
                          confirmDeleteId === host.id
                            ? 'bg-red-600 text-white'
                            : 'w-8 px-0 text-red-500/75 hover:bg-red-500/10'
                        }`}
                      >
                        {confirmDeleteId === host.id ? t('ssh.hosts.confirmDelete') : <Trash2 className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                {/* Expanded Quick Actions Panel */}
                {isExpanded && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 text-xs"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-4" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span>{t('ssh.hosts.authMethod')}: <strong style={{ color: 'var(--mo-fg-primary)' }}>{host.authMethod}</strong></span>
                      {jumpHostName && (
                        <span>{t('ssh.hosts.jumpHost')}: <strong style={{ color: 'var(--mo-fg-primary)' }}>{jumpHostName}</strong></span>
                      )}
                      <span>{t('ssh.hosts.portForwards')}: <strong style={{ color: 'var(--mo-fg-primary)' }}>{host.portForwards.length}</strong></span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenTerminal(host)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)', backgroundColor: 'var(--mo-bg-surface)' }}
                      >
                        <Terminal className="h-3 w-3" />
                        <span>{t('ssh.remote.openTerminal')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenSftp(host)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)', backgroundColor: 'var(--mo-bg-surface)' }}
                      >
                        <FolderOpen className="h-3 w-3" />
                        <span>{t('ssh.remote.openSftp')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenMonitor(host)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)', backgroundColor: 'var(--mo-bg-surface)' }}
                      >
                        <Activity className="h-3 w-3" />
                        <span>{t('ssh.remote.openMonitor')}</span>
                      </button>
                      {onAskAiHost && (
                        <button
                          type="button"
                          data-testid="ssh-host-ask-ai"
                          onClick={() => onAskAiHost(host)}
                          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-accent-primary)',
                            backgroundColor: 'var(--mo-bg-surface)',
                          }}
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>AI 诊断</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
