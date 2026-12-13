import { useCallback, useEffect, useState } from 'react';
import {
  Cloud,
  KeyRound,
  Laptop,
  Play,
  Plus,
  RefreshCw,
  Server,
  Square,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSegmentedControl,
  UiSelect,
} from '../../components/ui';

interface DeviceItem {
  id: string;
  deviceName: string;
  platform: string;
  appVersion: string;
  remoteControlEnabled: boolean;
  remoteDesktopEnabled: boolean;
  online: boolean;
  busy: boolean;
  pairingToken: string | null;
}

interface SshHostView {
  id: string;
  alias: string;
  hostname: string;
  port: number;
  username: string;
  authMethod: string;
  credentialsMasked: string;
  status: string;
}

interface CloudComputer {
  id: string;
  name: string;
  region: string;
  spec: string;
  status: string;
  endpointUrl: string | null;
}

export function DevicesView() {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const [tab, setTab] = useState<'devices' | 'ssh' | 'cloud'>('devices');
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [sshHosts, setSshHosts] = useState<SshHostView[]>([]);
  const [clouds, setClouds] = useState<CloudComputer[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);

  const [devName, setDevName] = useState('');
  const [devPlatform, setDevPlatform] = useState('macos');
  const [pairTokenInput, setPairTokenInput] = useState('');

  const [sshAlias, setSshAlias] = useState('');
  const [sshHost, setSshHost] = useState('');
  const [sshPort, setSshPort] = useState(22);
  const [sshUser, setSshUser] = useState('ubuntu');
  const [sshCreds, setSshCreds] = useState('');

  const [cloudName, setCloudName] = useState('');
  const [cloudRegion, setCloudRegion] = useState('global');
  const [cloudSpec, setCloudSpec] = useState('8c-32g-nvme');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [d, s, c] = await Promise.all([
        apiRequest<DeviceItem[]>('/api/v1/devices'),
        apiRequest<SshHostView[]>('/api/v1/ssh-hosts'),
        apiRequest<CloudComputer[]>('/api/v1/cloud-computers'),
      ]);
      setDevices(d);
      setSshHosts(s);
      setClouds(c);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleRegisterDevice = async () => {
    if (!devName.trim()) return;
    await apiRequest('/api/v1/devices', {
      method: 'POST',
      body: JSON.stringify({
        deviceName: devName.trim(),
        platform: devPlatform,
        remoteControlEnabled: true,
        remoteDesktopEnabled: false,
      }),
    });
    setDevName('');
    setCreateOpen(false);
    await refresh();
  };

  const handleTogglePerm = async (d: DeviceItem, field: 'rc' | 'rd') => {
    await apiRequest(`/api/v1/devices/${d.id}/permissions`, {
      method: 'PUT',
      body: JSON.stringify(
        field === 'rc'
          ? { remoteControlEnabled: !d.remoteControlEnabled }
          : { remoteDesktopEnabled: !d.remoteDesktopEnabled },
      ),
    });
    await refresh();
  };

  const handleIssuePair = async (id: string) => {
    const updated = await apiRequest<DeviceItem>(`/api/v1/devices/${id}/pairing-token`, {
      method: 'POST',
    });
    setNotice(`Pairing token for ${updated.deviceName}: ${updated.pairingToken}`);
    await refresh();
  };

  const handleClaimPair = async () => {
    if (!pairTokenInput.trim()) return;
    const paired = await apiRequest<DeviceItem>('/api/v1/devices/pair', {
      method: 'POST',
      body: JSON.stringify({
        pairingToken: pairTokenInput.trim(),
        deviceName: 'Paired Peer',
        platform: 'ios',
      }),
    });
    setPairTokenInput('');
    setCreateOpen(false);
    setNotice(`Paired device ${paired.deviceName} (${paired.id})`);
    await refresh();
  };

  const handleAddSsh = async () => {
    if (!sshAlias.trim() || !sshHost.trim()) return;
    await apiRequest('/api/v1/ssh-hosts', {
      method: 'POST',
      body: JSON.stringify({
        alias: sshAlias.trim(),
        hostname: sshHost.trim(),
        port: sshPort,
        username: sshUser.trim() || 'root',
        authMethod: 'key',
        credentials: sshCreds,
      }),
    });
    setSshAlias('');
    setSshHost('');
    setSshCreds('');
    setCreateOpen(false);
    await refresh();
  };

  const handleTestSsh = async (id: string) => {
    const res = await apiRequest<{ reachable: boolean; latencyMs: number; status: string }>(
      `/api/v1/ssh-hosts/${id}/test`,
      { method: 'POST' },
    );
    setNotice(`SSH Probe: ${res.status} (${res.latencyMs}ms)`);
    await refresh();
  };

  const handleProvisionCloud = async () => {
    if (!cloudName.trim()) return;
    await apiRequest('/api/v1/cloud-computers', {
      method: 'POST',
      body: JSON.stringify({
        name: cloudName.trim(),
        region: cloudRegion,
        spec: cloudSpec,
      }),
    });
    setCloudName('');
    setCreateOpen(false);
    await refresh();
  };

  const primaryLabel =
    tab === 'devices'
      ? isZh
        ? '注册或配对设备'
        : 'Add Device'
      : tab === 'ssh'
        ? isZh
          ? '添加 SSH 主机'
          : 'Add Host'
        : isZh
          ? '创建云电脑'
          : 'Provision VM';

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<Laptop className="h-5 w-5 shrink-0" />}
        title={isZh ? '远程与设备' : 'Remote & Devices'}
        subtitle={
          isZh
            ? '统一管理已连接设备与远程桌面/控制权限、AES 加密 SSH 跳板机及云电脑实例。'
            : 'Manage linked devices, remote control/desktop gates, SSH hosts, and cloud VMs.'
        }
        actions={
          <>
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
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{primaryLabel}</span>
            </button>
          </>
        }
      />

      {notice && (
        <div
          className="flex items-center justify-between rounded-xl border px-4 py-2 text-xs"
          style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-60">✕</button>
        </div>
      )}

      <UiSegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { id: 'devices', label: isZh ? '互联设备' : 'Devices', count: devices.length },
          { id: 'ssh', label: isZh ? 'SSH 主机' : 'SSH Hosts', count: sshHosts.length },
          { id: 'cloud', label: isZh ? '云电脑' : 'Cloud Computers', count: clouds.length },
        ]}
      />

      {tab === 'devices' && (
        devices.length === 0 && !loading ? (
          <UiEmptyState
            icon={<Laptop className="h-6 w-6" />}
            title={isZh ? '暂无互联设备' : 'No linked devices'}
            description={isZh ? '注册本机或通过配对令牌绑定另一台电脑/手机以开启远程调用。' : 'Register this workstation or claim a pairing token.'}
            action={
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{primaryLabel}</span>
              </button>
            }
          />
        ) : (
          <div className="space-y-2.5">
            {devices.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-xs"
                style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
              >
                <div>
                  <div className="flex items-center gap-2 font-semibold">
                    <span>{d.deviceName}</span>
                    <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] text-blue-500">
                      {d.platform}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {d.id} · {d.online ? 'online' : 'offline'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTogglePerm(d, 'rc')}
                    className={`h-7 cursor-pointer rounded-full border px-2.5 text-[11px] font-medium ${
                      d.remoteControlEnabled ? 'border-emerald-500/50 text-emerald-500' : ''
                    }`}
                    style={!d.remoteControlEnabled ? { borderColor: 'var(--mo-border-default)' } : undefined}
                  >
                    Remote Control: {d.remoteControlEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTogglePerm(d, 'rd')}
                    className={`h-7 cursor-pointer rounded-full border px-2.5 text-[11px] font-medium ${
                      d.remoteDesktopEnabled ? 'border-emerald-500/50 text-emerald-500' : ''
                    }`}
                    style={!d.remoteDesktopEnabled ? { borderColor: 'var(--mo-border-default)' } : undefined}
                  >
                    Remote Desktop: {d.remoteDesktopEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleIssuePair(d.id)}
                    className="mo-hover h-7 cursor-pointer rounded-full border px-2.5 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    Pair Token
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void apiRequest(`/api/v1/devices/${d.id}`, { method: 'DELETE' }).then(refresh)
                    }
                    className="cursor-pointer rounded-lg p-1 text-red-500 hover:bg-red-500/10"
                    aria-label={`Revoke ${d.deviceName}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {tab === 'ssh' && (
        sshHosts.length === 0 && !loading ? (
          <UiEmptyState
            icon={<Server className="h-6 w-6" />}
            title={isZh ? '暂无 SSH 主机' : 'No SSH hosts saved'}
            description={isZh ? '保存加密凭据的远程服务器，一键探测连通性。' : 'Store encrypted SSH credentials and test reachability.'}
            action={
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{primaryLabel}</span>
              </button>
            }
          />
        ) : (
          <div className="space-y-2.5">
            {sshHosts.map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between rounded-2xl border p-4 text-xs"
                style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
              >
                <div>
                  <div className="font-semibold">
                    {h.alias} ({h.username}@{h.hostname}:{h.port})
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    status: {h.status} · key: {h.credentialsMasked || 'none'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTestSsh(h.id)}
                    className="mo-hover h-7 cursor-pointer rounded-full border px-2.5 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    Test TCP
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void apiRequest(`/api/v1/ssh-hosts/${h.id}`, { method: 'DELETE' }).then(refresh)
                    }
                    className="cursor-pointer rounded-lg p-1 text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {tab === 'cloud' && (
        clouds.length === 0 && !loading ? (
          <UiEmptyState
            icon={<Cloud className="h-6 w-6" />}
            title={isZh ? '暂无云电脑实例' : 'No cloud computers provisioned'}
            description={isZh ? '按需开通远程沙箱主机执行长时编译与构建。' : 'Provision remote cloud sandboxes on demand.'}
            action={
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{primaryLabel}</span>
              </button>
            }
          />
        ) : (
          <div className="space-y-2.5">
            {clouds.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-2xl border p-4 text-xs"
                style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
              >
                <div>
                  <div className="font-semibold">
                    {c.name} · <span className="text-blue-500">{c.spec}</span>
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {c.region} · status: {c.status}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {c.status !== 'running' ? (
                    <button
                      type="button"
                      onClick={() =>
                        void apiRequest(`/api/v1/cloud-computers/${c.id}/start`, { method: 'POST' }).then(refresh)
                      }
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-emerald-500/40 px-2.5 text-[11px] text-emerald-500"
                    >
                      <Play className="h-3 w-3" />
                      Start
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        void apiRequest(`/api/v1/cloud-computers/${c.id}/stop`, { method: 'POST' }).then(refresh)
                      }
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-amber-500/40 px-2.5 text-[11px] text-amber-500"
                    >
                      <Square className="h-3 w-3" />
                      Stop
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void apiRequest(`/api/v1/cloud-computers/${c.id}`, { method: 'DELETE' }).then(refresh)
                    }
                    className="cursor-pointer rounded-lg p-1 text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* Contextual Create Modal */}
      <UiModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={primaryLabel}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (tab === 'devices') void handleRegisterDevice();
                else if (tab === 'ssh') void handleAddSsh();
                else void handleProvisionCloud();
              }}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{primaryLabel}</span>
            </button>
          </>
        }
      >
        {tab === 'devices' && (
          <div className="space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>Device Name</span>
                <UiInput
                  value={devName}
                  onChange={(e) => setDevName(e.target.value)}
                  placeholder="MacBook Studio"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>Platform</span>
                <UiSelect
                  variant="field"
                  ariaLabel="Device Platform"
                  value={devPlatform}
                  onChange={setDevPlatform}
                  options={[
                    { value: 'macos', label: 'macos' },
                    { value: 'windows', label: 'windows' },
                    { value: 'linux', label: 'linux' },
                    { value: 'ios', label: 'ios' },
                    { value: 'android', label: 'android' },
                  ]}
                />
              </label>
            </div>

            <div className="border-t pt-3 space-y-2" style={{ borderColor: 'var(--mo-border-default)' }}>
              <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {isZh ? '或者输入配对令牌认领设备' : 'Or claim an existing pairing token'}
              </span>
              <div className="flex gap-2">
                <UiInput
                  value={pairTokenInput}
                  onChange={(e) => setPairTokenInput(e.target.value)}
                  placeholder="pair_..."
                  className="flex-1"
                />
                <button
                  type="button"
                  onClick={() => void handleClaimPair()}
                  className="mo-hover inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-medium"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Claim Pair
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'ssh' && (
          <div className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <UiInput value={sshAlias} onChange={(e) => setSshAlias(e.target.value)} placeholder="Alias" />
              <UiInput value={sshHost} onChange={(e) => setSshHost(e.target.value)} placeholder="Hostname / IP" />
              <UiInput type="number" value={sshPort} onChange={(e) => setSshPort(Number(e.target.value))} placeholder="Port" />
              <UiInput value={sshUser} onChange={(e) => setSshUser(e.target.value)} placeholder="Username" />
            </div>
            <UiInput
              type="password"
              value={sshCreds}
              onChange={(e) => setSshCreds(e.target.value)}
              placeholder="Key / Passphrase"
            />
          </div>
        )}

        {tab === 'cloud' && (
          <div className="space-y-3 text-xs">
            <UiInput value={cloudName} onChange={(e) => setCloudName(e.target.value)} placeholder="Instance Name" />
            <div className="grid gap-3 sm:grid-cols-2">
              <UiSelect
                variant="field"
                ariaLabel="Cloud Region"
                value={cloudRegion}
                onChange={setCloudRegion}
                options={[
                  { value: 'global', label: 'global' },
                  { value: 'cn', label: 'cn' },
                  { value: 'eu', label: 'eu' },
                ]}
              />
              <UiInput value={cloudSpec} onChange={(e) => setCloudSpec(e.target.value)} placeholder="8c-32g-nvme" />
            </div>
          </div>
        )}
      </UiModal>
    </div>
  );
}
