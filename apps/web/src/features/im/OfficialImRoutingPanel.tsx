import { useCallback, useEffect, useState } from 'react';
import { Cloud, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import {
  deleteOfficialImChatPolicy,
  isCloudBackendConnected,
  linkOfficialImIdentity,
  listOfficialImChatPolicies,
  listOfficialImDispatches,
  listOfficialImIdentities,
  unlinkOfficialImIdentity,
  upsertOfficialImChatPolicy,
  type ImChatPolicyView,
  type ImCloudDispatchView,
  type ImIdentityLinkView,
} from '../../lib/cloudControlPlaneApi';
import { UiButton, UiInput, UiSelect } from '../../components/ui';

const OFFICIAL_PLATFORMS = [
  'feishu',
  'dingtalk',
  'wecom',
  'wechat',
  'slack',
  'telegram',
  'discord',
  'imessage',
  'taptap',
];

export function OfficialImRoutingPanel() {
  const [links, setLinks] = useState<ImIdentityLinkView[]>([]);
  const [policies, setPolicies] = useState<ImChatPolicyView[]>([]);
  const [dispatches, setDispatches] = useState<ImCloudDispatchView[]>([]);
  const [platform, setPlatform] = useState('feishu');
  const [extUser, setExtUser] = useState('');
  const [preferredDevice, setPreferredDevice] = useState('');
  const [extChat, setExtChat] = useState('');
  const [triggerMode, setTriggerMode] = useState<'mention' | 'all' | 'owner_only'>('mention');
  const [topicMode, setTopicMode] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const connected = isCloudBackendConnected();

  const loadAll = useCallback(async () => {
    if (!connected) return;
    setBusy(true);
    try {
      const [l, p, d] = await Promise.all([
        listOfficialImIdentities(),
        listOfficialImChatPolicies(),
        listOfficialImDispatches(10),
      ]);
      setLinks(l);
      setPolicies(p);
      setDispatches(d);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to load official IM routing');
    } finally {
      setBusy(false);
    }
  }, [connected]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!connected) {
    return null;
  }

  const handleLink = async () => {
    if (!extUser.trim()) return;
    setBusy(true);
    try {
      await linkOfficialImIdentity({
        platform,
        externalUserId: extUser.trim(),
        preferredDeviceId: preferredDevice.trim() || undefined,
      });
      setExtUser('');
      setNotice(`已绑定 ${platform} 用户身份`);
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to link identity');
    } finally {
      setBusy(false);
    }
  };

  const handlePolicy = async () => {
    if (!extChat.trim()) return;
    setBusy(true);
    try {
      await upsertOfficialImChatPolicy({
        platform,
        externalChatId: extChat.trim(),
        chatType: 'group',
        triggerMode,
        allowLegacyMembers: true,
        topicModeEnabled: topicMode,
      });
      setExtChat('');
      setNotice(`已保存 ${platform} 群聊路由策略`);
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to save policy');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      data-testid="official-im-routing-panel"
      className="space-y-4 rounded-2xl border p-4"
      style={{
        backgroundColor: 'var(--mo-bg-elevated)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cloud className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
          <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            官方云端 IM 路由（含 TapTap）与群聊权限策略
          </span>
        </div>
        <UiButton variant="secondary" size="sm" disabled={busy} onClick={() => void loadAll()}>
          <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
          <span>刷新</span>
        </UiButton>
      </div>

      {notice && (
        <div
          className="rounded-lg border px-3 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {notice}
        </div>
      )}

      {/* Identity Link */}
      <div className="grid gap-2 sm:grid-cols-[120px_1fr_1fr_auto]">
        <UiSelect
          value={platform}
          onChange={setPlatform}
          options={OFFICIAL_PLATFORMS.map((p) => ({ value: p, label: p }))}
        />
        <UiInput value={extUser} onChange={(e) => setExtUser(e.target.value)} placeholder="外部用户 ID (如 ou_xxx)" className="font-mono text-xs" />
        <UiInput value={preferredDevice} onChange={(e) => setPreferredDevice(e.target.value)} placeholder="偏好在线设备 ID (可选)" className="font-mono text-xs" />
        <UiButton variant="primary" size="sm" disabled={!extUser.trim() || busy} onClick={() => void handleLink()}>
          绑定身份
        </UiButton>
      </div>

      {/* Chat Policy */}
      <div className="grid gap-2 sm:grid-cols-[1fr_130px_auto_auto]">
        <UiInput value={extChat} onChange={(e) => setExtChat(e.target.value)} placeholder="群聊/会话 ID (如 oc_xxx)" className="font-mono text-xs" />
        <UiSelect
          value={triggerMode}
          onChange={(v) => setTriggerMode(v as 'mention' | 'all' | 'owner_only')}
          options={[
            { value: 'mention', label: '仅 @ 触发' },
            { value: 'all', label: '全部消息' },
            { value: 'owner_only', label: '仅拥有者' },
          ]}
        />
        <label className="flex items-center gap-1.5 px-1 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
          <input type="checkbox" checked={topicMode} onChange={(e) => setTopicMode(e.target.checked)} />
          <span>话题模式</span>
        </label>
        <UiButton variant="secondary" size="sm" disabled={!extChat.trim() || busy} onClick={() => void handlePolicy()}>
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>保存策略</span>
        </UiButton>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            已绑定身份 ({links.length})
          </div>
          {links.slice(0, 4).map((l) => (
            <div
              key={l.id}
              className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px]"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <span className="truncate">{l.platform} · {l.externalUserId}</span>
              <button type="button" onClick={() => void unlinkOfficialImIdentity(l.id).then(loadAll)} className="cursor-pointer opacity-60 hover:opacity-100">
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            群聊策略 ({policies.length})
          </div>
          {policies.slice(0, 4).map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px]"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <span className="truncate">{p.platform} · {p.externalChatId} · {p.triggerMode}</span>
              <button type="button" onClick={() => void deleteOfficialImChatPolicy(p.id).then(loadAll)} className="cursor-pointer opacity-60 hover:opacity-100">
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {dispatches.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            最近云端派发日志 ({dispatches.length})
          </div>
          {dispatches.slice(0, 4).map((d) => (
            <div
              key={d.id}
              className="rounded-lg border px-2.5 py-1 font-mono text-[10.5px]"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              [{d.status}] {d.platform} {d.externalChatId} → {d.targetDeviceId || 'offline'} ({d.detail || d.dispatchType})
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
