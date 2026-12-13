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

export function ImHubView() {
  const { t } = useI18n();
  const [platforms, setPlatforms] = useState<PlatformDescriptor[]>([]);
  const [bindings, setBindings] = useState<ImBindingView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ImMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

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
    setNewChannelId('');
    setNewCredentials('');
    setSelectedId(created.id);
    setNotice(`Bound ${created.platform} channel "${created.externalChannelId}".`);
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
    setNotice('Deleted IM channel binding.');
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
    <div className="h-full overflow-y-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <MessageSquare className="h-5 w-5" style={{ color: 'var(--mo-accent-primary)' }} />
            {t('im.title')}
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('im.subtitle')}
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
        <div className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-4 py-2 text-xs text-blue-300">
          {notice}
        </div>
      )}

      {/* Supported Platforms Grid */}
      <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
        {platforms.map((p) => (
          <div
            key={p.platform}
            className="rounded-lg border p-2.5 space-y-1"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex items-center justify-between text-xs font-semibold capitalize">
              <span>{p.platform}</span>
              {p.adapterRegistered && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
            </div>
            <div className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              Max {p.maxMessageChars} chars
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4">
          <section
            className="rounded-xl border p-4 space-y-3"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('im.bindTitle')}
            </h2>
            <select
              value={newPlatform}
              onChange={(e) => setNewPlatform(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {platforms.map((p) => (
                <option key={p.platform} value={p.platform}>
                  {p.platform}
                </option>
              ))}
            </select>
            <input
              value={newChannelId}
              onChange={(e) => setNewChannelId(e.target.value)}
              placeholder="External channel / chat ID"
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <input
              value={newSessionId}
              onChange={(e) => setNewSessionId(e.target.value)}
              placeholder="Target session ID (optional)"
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <input
              type="password"
              value={newCredentials}
              onChange={(e) => setNewCredentials(e.target.value)}
              placeholder={credentialHint}
              className="w-full rounded-lg border px-3 py-2 text-xs bg-transparent"
              style={{ borderColor: 'var(--mo-border-default)' }}
            />
            <button
              type="button"
              onClick={() => void handleCreateBinding()}
              className="w-full inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              {t('im.bindBtn')}
            </button>
          </section>

          <section
            className="rounded-xl border p-4 space-y-2"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('im.boundChannels')} ({bindings.length})
            </h2>
            {bindings.map((b) => {
              const active = b.id === selectedId;
              return (
                <div
                  key={b.id}
                  onClick={() => {
                    setSelectedId(b.id);
                    void loadMessages(b.id);
                  }}
                  className="cursor-pointer rounded-lg border p-3 flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                    borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold capitalize truncate">
                      {b.platform} · {b.externalChannelId}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {b.enabled ? 'enabled' : 'disabled'} {b.syncCursor ? `· cursor ${b.syncCursor}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => void handleToggle(b)}
                      className="cursor-pointer rounded border p-1"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                      title="Toggle binding"
                    >
                      <Power className={`h-3.5 w-3.5 ${b.enabled ? 'text-emerald-400' : 'text-zinc-500'}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(b.id)}
                      className="cursor-pointer rounded border p-1 text-red-400"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                      title="Delete binding"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {selected ? (
            <section
              className="rounded-xl border p-4 space-y-4"
              style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold capitalize">
                    {selected.platform} — {selected.externalChannelId}
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    Test live credentials, bidirectional routing &amp; platform chunking
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleTestConnection()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
                  style={{ borderColor: 'var(--mo-accent-primary)', color: 'var(--mo-accent-primary)' }}
                >
                  <Activity className="h-3.5 w-3.5" />
                  {t('im.testConn')}
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex gap-2">
                  <input
                    value={inboundText}
                    onChange={(e) => setInboundText(e.target.value)}
                    placeholder={t('im.simulateInbound')}
                    className="flex-1 rounded-lg border px-2.5 py-1.5 text-xs bg-transparent"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleSendInbound()}
                    className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    Ingest
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    value={outboundText}
                    onChange={(e) => setOutboundText(e.target.value)}
                    placeholder={t('im.sendOutbound')}
                    className="flex-1 rounded-lg border px-2.5 py-1.5 text-xs bg-transparent"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleSendOutbound()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                  >
                    <Send className="h-3 w-3" />
                    {t('common.send')}
                  </button>
                </div>
              </div>

              <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
                <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
                  Channel Traffic ({messages.length})
                </h3>
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border p-2.5 flex items-center justify-between gap-2 text-xs"
                    style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
                  >
                    <div>
                      <span
                        className={`mr-2 rounded px-1.5 py-0.5 text-[10px] ${
                          m.direction === 'inbound'
                            ? 'bg-blue-500/20 text-blue-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {m.direction}
                      </span>
                      <span>{m.contentText}</span>
                    </div>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        m.status === 'failed'
                          ? 'bg-red-500/15 text-red-400'
                          : m.status === 'simulated'
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {m.status}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section
              className="rounded-xl border p-8 text-center text-xs"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              Bind any of the 7 IM channels to test inbound/outbound routing.
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
