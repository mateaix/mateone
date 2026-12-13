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
  const { t } = useI18n();
  const [tab, setTab] = useState<'devices' | 'ssh' | 'cloud'>('devices');
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [sshHosts, setSshHosts] = useState<SshHostView[]>([]);
  const [clouds, setClouds] = useState<CloudComputer[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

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
    await refresh();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t('view.devices.title')}</h2>
          <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            Manage linked devices, independent Remote Control / Remote Desktop permissions, vaulted SSH hosts, and cloud VMs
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

      <div className="flex gap-2">
        {[
          { id: 'devices' as const, label: `Devices (${devices.length})`, icon: Laptop },
          { id: 'ssh' as const, label: `SSH Hosts (${sshHosts.length})`, icon: Server },
          { id: 'cloud' as const, label: `Cloud Computers (${clouds.length})`, icon: Cloud },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium"
              style={{
                backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
              }}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'devices' && (
        <div className="space-y-4">
          <section
            className="rounded-xl border p-4 space-y-3"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="grid gap-2 sm:grid-cols-4">
              <input
                value={devName}
                onChange={(e) => setDevName(e.target.value)}
                placeholder="New Device Name"
                className="rounded-lg border px-3 py-1.5 text-xs sm:col-span-2"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              />
              <select
                value={devPlatform}
                onChange={(e) => setDevPlatform(e.target.value)}
                className="rounded-lg border px-3 py-1.5 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              >
                <option value="macos">macos</option>
                <option value="windows">windows</option>
                <option value="linux">linux</option>
                <option value="ios">ios</option>
                <option value="android">android</option>
              </select>
              <button
                type="button"
                onClick={() => void handleRegisterDevice()}
                className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                style={{ backgroundColor: 'var(--mo-accent-primary)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                Register
              </button>
            </div>
            <div className="flex gap-2">
              <input
                value={pairTokenInput}
                onChange={(e) => setPairTokenInput(e.target.value)}
                placeholder="Paste pairing token (pair_...)"
                className="flex-1 rounded-lg border px-3 py-1.5 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
              />
              <button
                type="button"
                onClick={() => void handleClaimPair()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <KeyRound className="h-3.5 w-3.5" />
                Claim Pair
              </button>
            </div>
          </section>

          <div className="space-y-2">
            {devices.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
              >
                <div>
                  <div className="font-semibold">
                    {d.deviceName}{' '}
                    <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-400">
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
                    className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] ${
                      d.remoteControlEnabled ? 'border-emerald-500/50 text-emerald-400' : ''
                    }`}
                    style={!d.remoteControlEnabled ? { borderColor: 'var(--mo-border-default)' } : undefined}
                  >
                    Remote Control: {d.remoteControlEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTogglePerm(d, 'rd')}
                    className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] ${
                      d.remoteDesktopEnabled ? 'border-emerald-500/50 text-emerald-400' : ''
                    }`}
                    style={!d.remoteDesktopEnabled ? { borderColor: 'var(--mo-border-default)' } : undefined}
                  >
                    Remote Desktop: {d.remoteDesktopEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleIssuePair(d.id)}
                    className="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    Pair Token
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void apiRequest(`/api/v1/devices/${d.id}`, { method: 'DELETE' }).then(refresh)
                    }
                    className="cursor-pointer rounded p-1 text-red-400 hover:bg-red-500/10"
                    aria-label={`Revoke ${d.deviceName}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'ssh' && (
        <div className="space-y-4">
          <section
            className="rounded-xl border p-4 grid gap-2 sm:grid-cols-5"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <input
              value={sshAlias}
              onChange={(e) => setSshAlias(e.target.value)}
              placeholder="Alias"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <input
              value={sshHost}
              onChange={(e) => setSshHost(e.target.value)}
              placeholder="Hostname / IP"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <input
              type="number"
              value={sshPort}
              onChange={(e) => setSshPort(Number(e.target.value))}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <input
              value={sshUser}
              onChange={(e) => setSshUser(e.target.value)}
              placeholder="Username"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <input
              type="password"
              value={sshCreds}
              onChange={(e) => setSshCreds(e.target.value)}
              placeholder="Key / Passphrase"
              className="rounded-lg border px-3 py-1.5 text-xs sm:col-span-4"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <button
              type="button"
              onClick={() => void handleAddSsh()}
              className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Host
            </button>
          </section>

          <div className="space-y-2">
            {sshHosts.map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between rounded-xl border p-4 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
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
                    className="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    Test TCP
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void apiRequest(`/api/v1/ssh-hosts/${h.id}`, { method: 'DELETE' }).then(refresh)
                    }
                    className="cursor-pointer rounded p-1 text-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'cloud' && (
        <div className="space-y-4">
          <section
            className="rounded-xl border p-4 grid gap-2 sm:grid-cols-4"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <input
              value={cloudName}
              onChange={(e) => setCloudName(e.target.value)}
              placeholder="Instance Name"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <select
              value={cloudRegion}
              onChange={(e) => setCloudRegion(e.target.value)}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            >
              <option value="global">global</option>
              <option value="cn">cn</option>
              <option value="eu">eu</option>
            </select>
            <input
              value={cloudSpec}
              onChange={(e) => setCloudSpec(e.target.value)}
              placeholder="Spec (e.g. 8c-32g-nvme)"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
            />
            <button
              type="button"
              onClick={() => void handleProvisionCloud()}
              className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Provision
            </button>
          </section>

          <div className="space-y-2">
            {clouds.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-xl border p-4 text-xs"
                style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
              >
                <div>
                  <div className="font-semibold">
                    {c.name} · <span className="text-blue-400">{c.spec}</span>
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
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/40 px-2.5 py-1 text-[11px] text-emerald-400"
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
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-500/40 px-2.5 py-1 text-[11px] text-amber-400"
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
                    className="cursor-pointer rounded p-1 text-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
