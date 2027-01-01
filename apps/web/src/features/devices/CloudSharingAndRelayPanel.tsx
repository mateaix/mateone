import { useCallback, useEffect, useState } from 'react';
import { Bot, Link2, Radio, RefreshCw, Share2 } from 'lucide-react';
import {
  bindBotDevice,
  closeCollabRelaySession,
  createShareGrant,
  isCloudBackendConnected,
  listBotDeviceBindings,
  listCollabRelaySessions,
  listOwnedShareGrants,
  openCollabRelaySession,
  revokeShareGrant,
  type BotDeviceBindingView,
  type CollabRelaySessionView,
  type ShareGrantView,
} from '../../lib/cloudControlPlaneApi';
import { UiButton, UiInput, UiSelect } from '../../components/ui';

interface CloudSharingAndRelayPanelProps {
  defaultDeviceId?: string;
}

export function CloudSharingAndRelayPanel({ defaultDeviceId }: CloudSharingAndRelayPanelProps) {
  const [grants, setGrants] = useState<ShareGrantView[]>([]);
  const [relays, setRelays] = useState<CollabRelaySessionView[]>([]);
  const [bindings, setBindings] = useState<BotDeviceBindingView[]>([]);
  const [grantType, setGrantType] = useState<'device_share' | 'provider_share' | 'shared_task'>('device_share');
  const [resourceId, setResourceId] = useState(defaultDeviceId || 'dev-host');
  const [quotaMicros, setQuotaMicros] = useState('1000000');
  const [botIdDraft, setBotIdDraft] = useState('bot-ops-default');
  const [botDeviceDraft, setBotDeviceDraft] = useState(defaultDeviceId || 'dev-host');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const connected = isCloudBackendConnected();

  const loadAll = useCallback(async () => {
    if (!connected) return;
    setBusy(true);
    try {
      const [g, r, b] = await Promise.all([
        listOwnedShareGrants(),
        listCollabRelaySessions(),
        listBotDeviceBindings(),
      ]);
      setGrants(g);
      setRelays(r);
      setBindings(b);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to load sharing/relay state');
    } finally {
      setBusy(false);
    }
  }, [connected]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (defaultDeviceId) {
      setResourceId((prev) => (prev === 'dev-host' ? defaultDeviceId : prev));
      setBotDeviceDraft((prev) => (prev === 'dev-host' ? defaultDeviceId : prev));
    }
  }, [defaultDeviceId]);

  if (!connected) {
    return null;
  }

  const handleCreateGrant = async () => {
    if (!resourceId.trim()) return;
    setBusy(true);
    try {
      const res = await createShareGrant({
        grantType,
        resourceId: resourceId.trim(),
        resourceName: `${grantType}:${resourceId.trim()}`,
        permissions: grantType === 'provider_share' ? ['invoke'] : ['read', 'control'],
        guestAllowed: grantType === 'shared_task',
        quotaLimitUsdMicros: grantType === 'provider_share' ? Number(quotaMicros) || 0 : 0,
        maxUses: 3,
      });
      setNotice(`已生成邀请链接：${res.joinUrl}`);
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to create grant');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenRelay = async () => {
    const dev = defaultDeviceId || resourceId.trim();
    if (!dev) return;
    setBusy(true);
    try {
      const res = await openCollabRelaySession({
        deviceId: dev,
        e2eeKeyFingerprint: `sha256:${Date.now().toString(16)}`,
        allowGuests: false,
        maxPeers: 4,
      });
      setNotice(`已开启 E2EE 中继房间 ${res.session.roomId} → ${res.session.relayEndpoint}`);
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to open relay session');
    } finally {
      setBusy(false);
    }
  };

  const handleBindBot = async () => {
    if (!botIdDraft.trim() || !botDeviceDraft.trim()) return;
    setBusy(true);
    try {
      const res = await bindBotDevice(botIdDraft.trim(), { deviceId: botDeviceDraft.trim() });
      setNotice(
        `Bot ${res.binding.botId} → ${res.binding.deviceId} (epoch ${res.binding.migrationEpoch}${res.staleIgnored ? ', stale ignored' : ''})`,
      );
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to bind bot');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      data-testid="cloud-sharing-relay-panel"
      className="space-y-4 rounded-2xl border p-4"
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Share2 className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
          <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            云端三向授权、E2EE 中继房间与 Bot 设备绑定
          </span>
        </div>
        <UiButton variant="secondary" size="sm" disabled={busy} onClick={() => void loadAll()}>
          <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
          <span>刷新</span>
        </UiButton>
      </div>

      {notice && (
        <div
          className="break-all rounded-lg border px-3 py-1.5 font-mono text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {notice}
        </div>
      )}

      {/* Three-way share grant creator */}
      <div className="grid gap-2 sm:grid-cols-[150px_1fr_130px_auto]">
        <UiSelect
          value={grantType}
          onChange={(v) => setGrantType(v as 'device_share' | 'provider_share' | 'shared_task')}
          options={[
            { value: 'device_share', label: '设备共享' },
            { value: 'provider_share', label: '模型配额共享' },
            { value: 'shared_task', label: '协作会话' },
          ]}
        />
        <UiInput
          value={resourceId}
          onChange={(e) => setResourceId(e.target.value)}
          placeholder="资源 ID（设备/模型/会话）"
          className="font-mono text-xs"
        />
        <UiInput
          value={quotaMicros}
          onChange={(e) => setQuotaMicros(e.target.value)}
          disabled={grantType !== 'provider_share'}
          placeholder="配额微美元"
          className="font-mono text-xs"
        />
        <UiButton variant="primary" size="sm" disabled={busy} onClick={() => void handleCreateGrant()}>
          <Link2 className="h-3.5 w-3.5" />
          <span>生成邀请</span>
        </UiButton>
      </div>

      {grants.length > 0 && (
        <div className="space-y-1.5">
          {grants.slice(0, 5).map((g) => (
            <div
              key={g.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[11px]"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <span className="font-mono" style={{ color: 'var(--mo-fg-primary)' }}>
                {g.grantType} · {g.resourceId} · {g.usedCount}/{g.maxUses} · {g.status}
              </span>
              {g.status !== 'revoked' && (
                <UiButton variant="secondary" size="sm" onClick={() => void revokeShareGrant(g.id).then(loadAll)}>
                  撤销
                </UiButton>
              )}
            </div>
          ))}
        </div>
      )}

      {/* E2EE Relay Session Broker */}
      <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            <Radio className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>E2EE 协作中继会话 ({relays.length})</span>
          </div>
          <UiButton variant="secondary" size="sm" disabled={busy} onClick={() => void handleOpenRelay()}>
            开启中继房间
          </UiButton>
        </div>
        {relays.slice(0, 4).map((r) => (
          <div
            key={r.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 font-mono text-[11px]"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <span>
              {r.roomId} · peers {r.activePeers}/{r.maxPeers} · {r.status}
            </span>
            {r.status === 'active' && (
              <UiButton variant="secondary" size="sm" onClick={() => void closeCollabRelaySession(r.id).then(loadAll)}>
                关闭
              </UiButton>
            )}
          </div>
        ))}
      </div>

      {/* Bot Device Bindings (Monotonic Epoch) */}
      <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
        <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
          <Bot className="h-3.5 w-3.5" />
          <span>Bot 设备归属与单调迁移纪元 ({bindings.length})</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <UiInput value={botIdDraft} onChange={(e) => setBotIdDraft(e.target.value)} placeholder="botId" className="font-mono text-xs" />
          <UiInput value={botDeviceDraft} onChange={(e) => setBotDeviceDraft(e.target.value)} placeholder="deviceId" className="font-mono text-xs" />
          <UiButton variant="secondary" size="sm" disabled={busy} onClick={() => void handleBindBot()}>
            绑定 / 迁移
          </UiButton>
        </div>
        {bindings.slice(0, 4).map((b) => (
          <div
            key={b.botId}
            className="rounded-lg border px-3 py-1 font-mono text-[11px]"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            {b.botId} → {b.deviceId} · epoch {b.migrationEpoch}
            {b.previousDeviceId ? ` (prev: ${b.previousDeviceId})` : ''}
          </div>
        ))}
      </div>
    </section>
  );
}
