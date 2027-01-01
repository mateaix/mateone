import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Laptop,
  Network,
  Pencil,
  Terminal,
  Zap,
  Monitor,
  ShieldAlert,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { UiInput } from '../../components/ui';
import { SshRemoteHostsPanel } from '../ssh/SshRemoteHostsPanel';
import { sshTransport } from '../ssh/sshTransport';
import type { SshHostAsset } from '../ssh/sshTypes';
import { RemoteHomeAccessCard } from './RemoteHomeAccessCard';
import {
  RemoteDesktopModal,
  RemotePowerWolModal,
  RemoteTerminalModal,
} from './RemoteInteractiveModals';
import { RemoteTopologyCard } from './RemoteTopologyCard';
import { CloudSharingAndRelayPanel } from './CloudSharingAndRelayPanel';
import { UnattendedStartupModal } from './UnattendedStartupModal';
import { remoteAccessApi, type RemoteOverview } from './remoteAccessApi';

interface CloudComputer {
  id: string;
  name: string;
  region: string;
  spec: string;
  status: string;
  endpointUrl: string | null;
}

function SwitchToggle({
  checked,
  disabled,
  testId,
  ariaLabel,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  testId?: string;
  ariaLabel: string;
  onChange: () => void;
}) {
  return (
    <button
      data-testid={testId}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onChange}
      className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45"
      style={{
        backgroundColor: checked ? '#2563eb' : 'rgba(120, 120, 128, 0.36)',
      }}
    >
      <span
        className="inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform"
        style={{
          transform: checked ? 'translateX(22px)' : 'translateX(2px)',
        }}
      />
    </button>
  );
}

export function DevicesView({
  onNavigateSsh,
}: {
  onNavigateSsh?: () => void;
}) {
  const { t } = useI18n();

  const [overview, setOverview] = useState<RemoteOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  const [unattendedOpen, setUnattendedOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState(false);
  const [powerOpen, setPowerOpen] = useState(false);

  const [sshSectionOpen, setSshSectionOpen] = useState(false);
  const [sshHosts, setSshHosts] = useState<SshHostAsset[]>([]);
  const [sshWarnings, setSshWarnings] = useState<string[]>([]);
  const [syncingSsh, setSyncingSsh] = useState(false);
  const [clouds, setClouds] = useState<CloudComputer[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, hosts, cloudList] = await Promise.all([
        remoteAccessApi.overview().catch(() => null),
        sshTransport.listHosts().catch(() => [] as SshHostAsset[]),
        apiRequest<CloudComputer[]>('/api/v1/cloud-computers').catch(() => [] as CloudComputer[]),
      ]);
      if (ov) {
        setOverview(ov);
        setNameDraft(ov.config.deviceName);
      }
      setSshHosts(hosts);
      setClouds(Array.isArray(cloudList) ? cloudList : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleToggle = async (
    key:
      | 'remoteControlEnabled'
      | 'remoteDesktopEnabled'
      | 'remoteTerminalEnabled'
      | 'remotePowerEnabled'
      | 'remoteSshEnabled',
  ) => {
    if (!overview) return;
    setSavingKey(key);
    try {
      const next = await remoteAccessApi.updateConfig({
        [key]: !overview.config[key],
      });
      setOverview(next);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingKey(null);
    }
  };

  const handleSaveDeviceName = async () => {
    if (!overview || !nameDraft.trim()) {
      setEditingName(false);
      return;
    }
    setSavingKey('deviceName');
    try {
      const next = await remoteAccessApi.updateConfig({ deviceName: nameDraft.trim() });
      setOverview(next);
      setEditingName(false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingKey(null);
    }
  };

  const handleDisconnectAll = async () => {
    try {
      const res = await remoteAccessApi.disconnectAll();
      const next = await remoteAccessApi.overview();
      setOverview(next);
      setNotice(t('remote.disconnectedAllNotice', { count: res.disconnected }));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSyncSsh = async () => {
    setSyncingSsh(true);
    try {
      const res = await sshTransport.syncLocalSshConfig();
      setSshWarnings(res.warnings);
      setSshHosts(await sshTransport.listHosts());
    } finally {
      setSyncingSsh(false);
    }
  };

  const openSshWorkbench = () => {
    if (onNavigateSsh) {
      onNavigateSsh();
    } else {
      window.location.href = '/ssh';
    }
  };

  const cfg = overview?.config;
  const hw = overview?.hardware;
  const otherPeerCount = overview?.peers.length ?? 0;
  const activeOnlineCount = overview?.peers.filter((p) => p.online).length ?? 0;

  const hardwareSubtitle = [
    hw?.osLabel,
    hw ? `MateOne ${hw.appVersion}` : null,
    hw?.hardwareModel,
    hw?.memoryGb ? `${hw.memoryGb} GB` : null,
    t('remote.statusConnected'),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div data-testid="remote-connection-view" className="mx-auto max-w-5xl space-y-5 p-6">
      {/* Page Header */}
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{t('remote.title')}</h1>
        <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
          {t('remote.subtitle')}
        </p>
      </div>

      {notice && (
        <div
          className="flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="cursor-pointer opacity-60 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {/* Active remote peers warning bar */}
      {activeOnlineCount > 0 && (
        <div
          data-testid="remote-active-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <ShieldAlert className="h-4 w-4" />
            {t('remote.activeSessionBanner', { count: activeOnlineCount })}
          </span>
          <button
            type="button"
            onClick={() => void handleDisconnectAll()}
            className="cursor-pointer rounded-full border border-emerald-500/40 px-3 py-1 text-[11px] font-medium hover:bg-emerald-500/15"
          >
            {t('remote.disconnectNow')}
          </button>
        </div>
      )}

      {/* Loading skeleton */}
      {loading && !overview ? (
        <div
          className="rounded-2xl border p-8 text-center text-xs"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          {t('remote.loading')}
        </div>
      ) : overview && cfg && hw ? (
        <>
          {/* Section Header: 我的设备 */}
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t('remote.myDevicesTitle')}</h2>
            <button
              type="button"
              onClick={() => {
                document
                  .querySelector('[data-testid="remote-topology-card"]')
                  ?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="inline-flex cursor-pointer items-center gap-1 text-xs hover:underline"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <span>
                {otherPeerCount === 0
                  ? t('remote.noOtherDevices')
                  : t('remote.otherDevicesCount', { count: otherPeerCount })}
              </span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Primary Local Device Card */}
          <section
            data-testid="remote-local-device-card"
            className="space-y-4 rounded-2xl border p-5"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            {/* Device identity row */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <Laptop className="h-5 w-5" />
                </div>
                <div className="space-y-0.5">
                  {editingName ? (
                    <div className="flex items-center gap-2">
                      <UiInput
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveDeviceName();
                          if (e.key === 'Escape') setEditingName(false);
                        }}
                        className="h-7 w-48 text-xs"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveDeviceName()}
                        className="inline-flex h-7 cursor-pointer items-center rounded-lg px-2 text-xs font-medium"
                        style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                      >
                        {t('common.save')}
                      </button>
                    </div>
                  ) : (
                    <div className="text-sm font-semibold">{cfg.deviceName}</div>
                  )}
                  <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {hardwareSubtitle}
                  </div>
                </div>
              </div>
              {!editingName && (
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(cfg.deviceName);
                    setEditingName(true);
                  }}
                  className="mo-hover cursor-pointer rounded-lg p-1.5"
                  style={{ color: 'var(--mo-fg-muted)' }}
                  aria-label={t('remote.renameDevice')}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Master switch: 允许同账号设备控制本机 */}
            <div className="flex items-center justify-between gap-4 border-t pt-4" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="space-y-0.5">
                <div className="text-xs font-medium">{t('remote.allowControlTitle')}</div>
                <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('remote.allowControlDesc')}
                </p>
              </div>
              <SwitchToggle
                testId="remote-toggle-control"
                checked={cfg.remoteControlEnabled}
                disabled={savingKey === 'remoteControlEnabled'}
                ariaLabel={t('remote.allowControlTitle')}
                onChange={() => void handleToggle('remoteControlEnabled')}
              />
            </div>

            {/* Unattended startup */}
            <div className="flex items-center justify-between gap-4 border-t pt-4" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="space-y-0.5">
                <div className="text-xs font-medium">{t('remote.unattended.rowTitle')}</div>
                <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('remote.unattended.rowDesc')}
                </p>
              </div>
              <button
                data-testid="remote-unattended-settings-btn"
                type="button"
                onClick={() => setUnattendedOpen(true)}
                className="mo-hover h-8 shrink-0 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                {t('remote.unattended.configureBtn')}
              </button>
            </div>
          </section>

          {/* Local network status pill card */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 text-xs"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div className="flex items-center gap-2.5">
              <Network className="h-4 w-4" style={{ color: 'var(--mo-fg-secondary)' }} />
              <span className="font-medium">{t('remote.localNetworkTitle')}</span>
              {hw.lanIpv4s[0] && (
                <span className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {hw.lanIpv4s[0]}
                </span>
              )}
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {hw.localNetworkAuthorized ? t('remote.localNetworkAuthorized') : t('remote.localNetworkUnavailable')}
              {hw.localNetworkAuthorized && <Check className="h-3.5 w-3.5" />}
            </span>
          </div>

          {/* 4 Sub-permission cards */}
          <div className="space-y-2.5">
            {/* Remote Desktop */}
            <div
              className="flex items-center justify-between gap-4 rounded-2xl border px-5 py-4"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">{t('remote.perm.desktopTitle')}</span>
                  {cfg.remoteControlEnabled && cfg.remoteDesktopEnabled && (
                    <button
                      type="button"
                      onClick={() => setDesktopOpen(true)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-blue-500/12 px-2 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400"
                    >
                      <Monitor className="h-2.5 w-2.5" />
                      {t('remote.perm.previewBtn')}
                    </button>
                  )}
                </div>
                <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('remote.perm.desktopDesc')}
                </p>
              </div>
              <SwitchToggle
                testId="remote-toggle-desktop"
                checked={cfg.remoteDesktopEnabled}
                disabled={savingKey === 'remoteDesktopEnabled'}
                ariaLabel={t('remote.perm.desktopTitle')}
                onChange={() => void handleToggle('remoteDesktopEnabled')}
              />
            </div>

            {/* Remote Terminal */}
            <div
              className="flex items-center justify-between gap-4 rounded-2xl border px-5 py-4"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">{t('remote.perm.terminalTitle')}</span>
                  {cfg.remoteControlEnabled && cfg.remoteTerminalEnabled && (
                    <button
                      data-testid="remote-open-terminal-btn"
                      type="button"
                      onClick={() => setTerminalOpen(true)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-blue-500/12 px-2 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400"
                    >
                      <Terminal className="h-2.5 w-2.5" />
                      {t('remote.perm.openTerminalBtn')}
                    </button>
                  )}
                </div>
                <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('remote.perm.terminalDesc')}
                </p>
              </div>
              <SwitchToggle
                testId="remote-toggle-terminal"
                checked={cfg.remoteTerminalEnabled}
                disabled={savingKey === 'remoteTerminalEnabled'}
                ariaLabel={t('remote.perm.terminalTitle')}
                onChange={() => void handleToggle('remoteTerminalEnabled')}
              />
            </div>

            {/* Remote Power & WOL */}
            <div
              className="flex items-center justify-between gap-4 rounded-2xl border px-5 py-4"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">{t('remote.perm.powerTitle')}</span>
                  <button
                    type="button"
                    onClick={() => setPowerOpen(true)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    <Zap className="h-2.5 w-2.5 text-amber-500" />
                    {t('remote.perm.powerWolBtn')}
                  </button>
                </div>
                <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('remote.perm.powerDesc')}
                </p>
              </div>
              <SwitchToggle
                testId="remote-toggle-power"
                checked={cfg.remotePowerEnabled}
                disabled={savingKey === 'remotePowerEnabled'}
                ariaLabel={t('remote.perm.powerTitle')}
                onChange={() => void handleToggle('remotePowerEnabled')}
              />
            </div>

            {/* Allow peer devices to SSH into this machine */}
            <div
              className="flex items-center justify-between gap-4 rounded-2xl border px-5 py-4"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">{t('remote.perm.sshTitle')}</span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px]"
                    style={{
                      backgroundColor: hw.sshdListening ? 'rgba(16, 185, 129, 0.14)' : 'var(--mo-bg-surface)',
                      color: hw.sshdListening ? '#10b981' : 'var(--mo-fg-muted)',
                    }}
                  >
                    {hw.sshdListening ? t('remote.perm.sshdReady') : t('remote.perm.sshdOff')}
                  </span>
                </div>
                <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('remote.perm.sshDesc')}
                </p>
              </div>
              <SwitchToggle
                testId="remote-toggle-ssh"
                checked={cfg.remoteSshEnabled}
                disabled={savingKey === 'remoteSshEnabled'}
                ariaLabel={t('remote.perm.sshTitle')}
                onChange={() => void handleToggle('remoteSshEnabled')}
              />
            </div>
          </div>

          {/* Dedicated Home-PC Remote Access Gateway Card */}
          <RemoteHomeAccessCard
            overview={overview}
            onUpdated={setOverview}
            onNotice={(msg) => setNotice(msg)}
          />

          {/* Topology & Traffic Card */}
          <RemoteTopologyCard
            overview={overview}
            sshHosts={sshHosts.map((h) => ({ id: h.id, alias: h.name, hostname: h.hostname }))}
            clouds={clouds}
            onUpdated={setOverview}
            onNotice={(msg) => setNotice(msg)}
          />

          <CloudSharingAndRelayPanel defaultDeviceId={overview?.config?.deviceId} />

          {/* Collapsible SSH Remote Hosts section */}
          <section
            className="rounded-2xl border p-4"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <button
              type="button"
              onClick={() => setSshSectionOpen((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-between text-xs font-semibold"
            >
              <span>{t('remote.sshSectionTitle', { count: sshHosts.length })}</span>
              {sshSectionOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            {sshSectionOpen && (
              <div className="mt-4">
                <SshRemoteHostsPanel
                  hosts={sshHosts}
                  configWarnings={sshWarnings}
                  syncing={syncingSsh}
                  onSyncLocal={handleSyncSsh}
                  onOpenKeys={openSshWorkbench}
                  onAddHost={openSshWorkbench}
                  onEditHost={() => openSshWorkbench()}
                  onDeleteHost={(id) => {
                    void sshTransport.deleteHost(id).then(() => sshTransport.listHosts()).then(setSshHosts);
                  }}
                  onConnect={async (h) => {
                    await sshTransport.connectHost(h.id);
                    setSshHosts(await sshTransport.listHosts());
                  }}
                  onDisconnect={async (id) => {
                    await sshTransport.disconnectHost(id);
                    setSshHosts(await sshTransport.listHosts());
                  }}
                  onToggleAutoConnect={async (h, enabled) => {
                    await sshTransport.upsertHost({
                      id: h.id,
                      name: h.name,
                      hostname: h.hostname,
                      port: h.port,
                      username: h.username,
                      group: h.group,
                      authMethod: h.authMethod,
                      tags: h.tags,
                      autoConnect: enabled,
                    });
                    setSshHosts(await sshTransport.listHosts());
                  }}
                  onOpenTerminal={() => openSshWorkbench()}
                  onOpenSftp={() => openSshWorkbench()}
                  onOpenMonitor={() => openSshWorkbench()}
                />
              </div>
            )}
          </section>

          {/* Modals */}
          <UnattendedStartupModal
            open={unattendedOpen}
            overview={overview}
            onClose={() => setUnattendedOpen(false)}
            onUpdated={setOverview}
          />
          <RemoteTerminalModal
            open={terminalOpen}
            onClose={() => setTerminalOpen(false)}
          />
          <RemoteDesktopModal
            open={desktopOpen}
            onClose={() => setDesktopOpen(false)}
          />
          <RemotePowerWolModal
            open={powerOpen}
            powerAllowed={cfg.remoteControlEnabled && cfg.remotePowerEnabled}
            onClose={() => setPowerOpen(false)}
          />
        </>
      ) : (
        <div
          className="rounded-2xl border p-6 text-center text-xs"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          {t('remote.runtimeUnavailable')}
        </div>
      )}
    </div>
  );
}
