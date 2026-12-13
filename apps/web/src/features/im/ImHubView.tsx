import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  MessageSquare,
  Plus,
  Power,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import {
  UiInput,
  UiModal,
  UiPageHeader,
  UiSelect,
} from '../../components/ui';

interface PlatformDescriptor {
  platform: string;
  maxMessageChars: number;
  adapterRegistered: boolean;
}

interface ImBindingView {
  id: string;
  accountId: string;
  platform: string;
  externalChannelId: string;
  sessionId: string | null;
  botId: string | null;
  credentialsMasked: string;
  syncCursor: string | null;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

interface ImMessage {
  id: string;
  bindingId: string;
  direction: string;
  externalMessageId: string | null;
  senderId: string | null;
  contentText: string;
  status: string;
  createdAt: number;
}

interface ConnectionTestResult {
  ok: boolean;
  mode: string;
  detail: string;
}

const PLATFORM_LABELS_ZH: Record<string, string> = {
  feishu: '飞书 / Lark',
  dingtalk: '钉钉',
  wecom: '企业微信',
  wechat: '个人微信 (iLink)',
  ilink: '个人微信 (iLink)',
  slack: 'Slack',
  telegram: 'Telegram',
  discord: 'Discord',
};

export function ImHubView() {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const [platforms, setPlatforms] = useState<PlatformDescriptor[]>([]);
  const [bindings, setBindings] = useState<ImBindingView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ImMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [bindOpen, setBindOpen] = useState(false);
  const [newPlatform, setNewPlatform] = useState('feishu');
  const [newChannelId, setNewChannelId] = useState('');
  const [newSessionId, setNewSessionId] = useState('');
  const [newCredentials, setNewCredentials] = useState('');

  const [inboundText, setInboundText] = useState('');
  const [outboundText, setOutboundText] = useState('');

  const loadMessages = useCallback(async (bindingId: string) => {
    const msgs = await apiRequest<ImMessage[]>(`/api/v1/im/bindings/${bindingId}/messages`);
    setMessages(msgs);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [platList, bindList] = await Promise.all([
        apiRequest<PlatformDescriptor[]>('/api/v1/im/platforms'),
        apiRequest<ImBindingView[]>('/api/v1/im/bindings'),
      ]);
      setPlatforms(platList);
      setBindings(bindList);
      const nextId =
        selectedId && bindList.some((b) => b.id === selectedId)
          ? selectedId
          : (bindList[0]?.id ?? null);
      setSelectedId(nextId);
      if (nextId) {
        await loadMessages(nextId);
      } else {
        setMessages([]);
      }
    } finally {
      setLoading(false);
    }
  }, [loadMessages, selectedId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selected = bindings.find((b) => b.id === selectedId) ?? null;

  const openBindForPlatform = (platform: string) => {
    setNewPlatform(platform);
    setNewChannelId('');
    setNewSessionId('');
    setNewCredentials('');
    setBindOpen(true);
  };

  const handleCreateBinding = async () => {
    if (!newChannelId.trim()) return;
    const created = await apiRequest<ImBindingView>('/api/v1/im/bindings', {
      method: 'POST',
      body: JSON.stringify({
        platform: newPlatform,
        externalChannelId: newChannelId.trim(),
        sessionId: newSessionId.trim() || undefined,
        credentials: newCredentials.trim() || undefined,
      }),
    });
    setBindOpen(false);
    setSelectedId(created.id);
    setNotice(isZh ? `已绑定 ${created.platform} 渠道「${created.externalChannelId}」` : `Bound ${created.platform} channel "${created.externalChannelId}".`);
    await refresh();
  };

  const handleToggle = async (b: ImBindingView) => {
    await apiRequest(`/api/v1/im/bindings/${b.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled: !b.enabled }),
    });
    await refresh();
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/api/v1/im/bindings/${id}`, { method: 'DELETE' });
    setNotice(isZh ? '已移除 IM 渠道绑定' : 'Deleted IM channel binding.');
    await refresh();
  };

  const handleSendInbound = async () => {
    if (!selected || !inboundText.trim()) return;
    await apiRequest(`/api/v1/im/bindings/${selected.id}/inbound`, {
      method: 'POST',
      body: JSON.stringify({ senderId: 'tester_user', contentText: inboundText.trim() }),
    });
    setInboundText('');
    await loadMessages(selected.id);
  };

  const handleSendOutbound = async () => {
    if (!selected || !outboundText.trim()) return;
    const sent = await apiRequest<ImMessage[]>(`/api/v1/im/bindings/${selected.id}/outbound`, {
      method: 'POST',
      body: JSON.stringify({ contentText: outboundText.trim() }),
    });
    setOutboundText('');
    const latestStatus = sent[0]?.status ?? 'delivered';
    setNotice(`Sent ${sent.length} chunk(s) to ${selected.platform} (${latestStatus}).`);
    await loadMessages(selected.id);
  };

  const handleTestConnection = async () => {
    if (!selected) return;
    const res = await apiRequest<ConnectionTestResult>(`/api/v1/im/bindings/${selected.id}/test`, {
      method: 'POST',
    });
    setNotice(`[${res.mode}] ${res.ok ? 'OK' : 'Failed'}: ${res.detail}`);
  };

  const credentialHint =
    newPlatform === 'feishu'
      ? 'Webhook URL (https://open.feishu.cn/...) or {"appId","appSecret"}'
      : newPlatform === 'telegram'
        ? 'Telegram Bot Token (123456:ABC...) or empty for simulated'
        : 'Bot token / webhook secret (optional)';

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <UiPageHeader
        icon={<MessageSquare className="h-5 w-5 shrink-0" />}
        title={isZh ? 'IM 机器人' : 'IM Bots'}
        subtitle={t('im.subtitle')}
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
              onClick={() => openBindForPlatform(platforms[0]?.platform ?? 'feishu')}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('im.bindBtn')}</span>
            </button>
          </>
        }
      />

      {notice && (
        <div
          className="flex items-center justify-between rounded-xl border px-4 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-60">
            ✕
          </button>
        </div>
      )}

      {/* 7-Platform Integration Catalog Grid */}
      <div className="space-y-2.5">
        <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
          {isZh ? '支持接入的 IM 平台' : 'Supported Integrations'}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {platforms.map((p) => {
            const count = bindings.filter((b) => b.platform === p.platform).length;
            const displayName = isZh
              ? PLATFORM_LABELS_ZH[p.platform.toLowerCase()] ?? p.platform
              : p.platform;
            return (
              <div
                key={p.platform}
                className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                style={{
                  backgroundColor: 'var(--mo-composer-bg)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold capitalize">{displayName}</span>
                    {count > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                        <CheckCircle2 className="h-3 w-3" />
                        {isZh ? `${count} 已连接` : `${count} connected`}
                      </span>
                    ) : (
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px]"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                      >
                        {isZh ? '未连接' : 'Not linked'}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh ? `单条分片上限 ${p.maxMessageChars} 字符` : `Auto-chunk @ ${p.maxMessageChars} chars`}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openBindForPlatform(p.platform)}
                  className="mo-hover h-7 w-full cursor-pointer rounded-full border text-[11px] font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                >
                  {isZh ? '连接配置' : 'Configure'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bound Channels Master-Detail (only shown when channels exist) */}
      {bindings.length > 0 && (
        <div
          className="grid min-h-[420px] overflow-hidden rounded-2xl border lg:grid-cols-[280px_1fr]"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <aside
            className="space-y-1.5 border-b p-3 lg:border-b-0 lg:border-r"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('im.boundChannels')} ({bindings.length})
            </div>
            {bindings.map((b) => {
              const active = b.id === selectedId;
              return (
                <div
                  key={b.id}
                  onClick={() => {
                    setSelectedId(b.id);
                    void loadMessages(b.id);
                  }}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                    active ? 'shadow-2xs' : 'mo-hover border-transparent'
                  }`}
                  style={{
                    backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
                    borderColor: active ? 'var(--mo-border-default)' : 'transparent',
                  }}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold capitalize">
                      {b.platform} · {b.externalChannelId}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {b.enabled ? (isZh ? '运行中' : 'enabled') : isZh ? '已停用' : 'disabled'}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => void handleToggle(b)}
                      className="mo-hover cursor-pointer rounded-lg p-1"
                      title="Toggle binding"
                    >
                      <Power className={`h-3.5 w-3.5 ${b.enabled ? 'text-emerald-500' : 'opacity-45'}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(b.id)}
                      className="cursor-pointer rounded-lg p-1 text-red-500 hover:bg-red-500/10"
                      title="Delete binding"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </aside>

          <section className="p-5 space-y-4">
            {selected && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold capitalize">
                      {selected.platform} — {selected.externalChannelId}
                    </h2>
                    <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      {isZh ? '验证凭据连通性、双向路由与自动消息分片' : 'Test live credentials & bidirectional routing'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleTestConnection()}
                    className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                  >
                    <Activity className="h-3.5 w-3.5" />
                    {t('im.testConn')}
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex gap-2">
                    <UiInput
                      value={inboundText}
                      onChange={(e) => setInboundText(e.target.value)}
                      placeholder={t('im.simulateInbound')}
                      className="min-w-0 flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSendInbound()}
                      className="mo-hover h-9 shrink-0 cursor-pointer rounded-lg border px-3 text-xs font-medium"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      Ingest
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <UiInput
                      value={outboundText}
                      onChange={(e) => setOutboundText(e.target.value)}
                      placeholder={t('im.sendOutbound')}
                      className="min-w-0 flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSendOutbound()}
                      className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-3 text-xs font-medium"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <Send className="h-3 w-3" />
                      {t('common.send')}
                    </button>
                  </div>
                </div>

                <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <h3 className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh ? `双向消息日志 (${messages.length})` : `Channel Traffic (${messages.length})`}
                  </h3>
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                      style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
                    >
                      <div>
                        <span
                          className={`mr-2 rounded px-1.5 py-0.5 text-[10px] ${
                            m.direction === 'inbound'
                              ? 'bg-blue-500/20 text-blue-500'
                              : 'bg-emerald-500/20 text-emerald-500'
                          }`}
                        >
                          {m.direction}
                        </span>
                        <span>{m.contentText}</span>
                      </div>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          m.status === 'failed'
                            ? 'bg-red-500/15 text-red-500'
                            : m.status === 'simulated'
                              ? 'bg-amber-500/15 text-amber-500'
                              : 'bg-emerald-500/15 text-emerald-500'
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* Bind IM Channel Modal */}
      <UiModal
        open={bindOpen}
        onClose={() => setBindOpen(false)}
        title={t('im.bindTitle')}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setBindOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={!newChannelId.trim()}
              onClick={() => void handleCreateBinding()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('im.bindBtn')}</span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? 'IM 平台' : 'Platform'}
            </span>
            <UiSelect
              variant="field"
              ariaLabel="IM Platform"
              value={newPlatform}
              onChange={setNewPlatform}
              options={platforms.map((p) => ({
                value: p.platform,
                label: isZh ? PLATFORM_LABELS_ZH[p.platform.toLowerCase()] ?? p.platform : p.platform,
              }))}
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '外部频道 / 群聊 ID' : 'External Channel / Chat ID'}
            </span>
            <UiInput
              value={newChannelId}
              onChange={(e) => setNewChannelId(e.target.value)}
              placeholder="oc_xxx or @channel"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '绑定对话 Session ID（可选）' : 'Target Session ID (optional)'}
            </span>
            <UiInput
              value={newSessionId}
              onChange={(e) => setNewSessionId(e.target.value)}
              placeholder="sess_..."
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? 'Bot Token / Webhook 密钥（可选）' : 'Credentials (optional)'}
            </span>
            <UiInput
              type="password"
              value={newCredentials}
              onChange={(e) => setNewCredentials(e.target.value)}
              placeholder={credentialHint}
            />
          </label>
        </div>
      </UiModal>
    </div>
  );
}
