import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Globe,
  KeyRound,
  Laptop,
  MessageSquare,
  Plus,
  Power,
  RefreshCw,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { SetupConciergeCard } from '../../components/SetupConciergeCard';
import {
  UiButton,
  UiEmptyState,
  UiInput,
  UiPageHeader,
  UiSegmentedControl,
  UiSelect,
  type UiSelectOption,
} from '../../components/ui';
import {
  getCatalogEntry,
  normalizePlatformId,
  PLATFORM_CATALOG,
  readCachedDefaults,
  writeCachedDefaults,
  type BotOptionDto,
  type ConnectionTestResult,
  type GroupPolicy,
  type ImBindingView,
  type ImDefaultsConfig,
  type ImMessage,
  type PlatformCatalogEntry,
  type PlatformDescriptor,
} from './imCatalog';
import { ImDefaultsCard } from './ImDefaultsCard';
import { ImConnectWizardModal, type ImWizardSubmitPayload } from './ImConnectWizardModal';

function parseDeliveryDiagnostic(
  m: ImMessage,
): { errorCode?: number; scope?: string; hint?: string } | null {
  if (
    m.direction !== 'outbound' ||
    !['permission_denied', 'chat_permission_denied', 'permanent_error', 'failed'].includes(m.status)
  ) {
    return null;
  }
  const raw = m.attachmentsJson?.trim();
  if (!raw || !raw.startsWith('{')) return null;
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const hint = typeof obj.hint === 'string' && obj.hint.trim() ? obj.hint.trim() : undefined;
    const scope = typeof obj.scope === 'string' && obj.scope.trim() ? obj.scope.trim() : undefined;
    const errorCode = typeof obj.errorCode === 'number' ? obj.errorCode : undefined;
    return hint || errorCode !== undefined ? { errorCode, scope, hint } : null;
  } catch {
    return null;
  }
}

function getStatusDisplay(status: string, t: (key: string) => string): { label: string; colorClass: string } {
  switch (status) {
    case 'delivered':
      return { label: t('im.statusDelivered'), colorClass: 'text-emerald-500' };
    case 'simulated':
      return { label: t('im.statusSimulated'), colorClass: 'text-[var(--mo-fg-muted)]' };
    case 'received':
      return { label: t('im.statusReceived'), colorClass: 'text-[var(--mo-fg-muted)]' };
    case 'permission_denied':
      return { label: t('im.statusPermissionDenied'), colorClass: 'text-rose-500 font-semibold' };
    case 'chat_permission_denied':
      return { label: t('im.statusChatPermissionDenied'), colorClass: 'text-amber-500 font-semibold' };
    case 'permanent_error':
      return { label: t('im.statusPermanentError'), colorClass: 'text-rose-500 font-semibold' };
    case 'failed':
      return { label: t('im.statusFailed'), colorClass: 'text-rose-500' };
    default:
      return { label: status, colorClass: 'text-[var(--mo-fg-muted)]' };
  }
}

export function ImHubView() {
  const { t } = useI18n();

  const platformLabel = useCallback(
    (platform: string) => {
      const entry = getCatalogEntry(platform);
      return t(`im.cat.${entry.id}.name`);
    },
    [t],
  );

  const platformTransport = useCallback(
    (entry: PlatformCatalogEntry) => t(`im.cat.${entry.id}.transport`),
    [t],
  );

  const [platforms, setPlatforms] = useState<PlatformDescriptor[]>(
    PLATFORM_CATALOG.map((p) => ({
      platform: p.id,
      maxMessageChars: p.maxChars,
      adapterRegistered: true,
    })),
  );
  const [bindings, setBindings] = useState<ImBindingView[]>([]);
  const [bots, setBots] = useState<BotOptionDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ImMessage[]>([]);
  const [defaultsCfg, setDefaultsCfg] = useState<ImDefaultsConfig>(() => readCachedDefaults());
  const [defaultsSaving, setDefaultsSaving] = useState(false);
  const [defaultsSavedAt, setDefaultsSavedAt] = useState<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Selected binding inline routing editors
  const [detailBotId, setDetailBotId] = useState('');
  const [detailWorkingDir, setDetailWorkingDir] = useState('');
  const [detailPolicy, setDetailPolicy] = useState<GroupPolicy>('mention_only');
  const [savingRouting, setSavingRouting] = useState(false);

  // Structured credential wizard modal state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardPlatform, setWizardPlatform] = useState('feishu');
  const [wizardEditingBinding, setWizardEditingBinding] = useState<ImBindingView | null>(null);
  const [wizardSaving, setWizardSaving] = useState(false);

  // Outbound & inbound test state
  const [outboundText, setOutboundText] = useState('');
  const [sendingOutbound, setSendingOutbound] = useState(false);
  const [inboundSender, setInboundSender] = useState('user-alice');
  const [inboundText, setInboundText] = useState('');
  const [debugOpen, setDebugOpen] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [testingConn, setTestingConn] = useState(false);

  const loadMessages = useCallback(async (bindingId: string) => {
    try {
      const msgs = await apiRequest<ImMessage[]>(
        `/api/v1/im/bindings/${encodeURIComponent(bindingId)}/messages`,
      );
      setMessages(Array.isArray(msgs) ? msgs : []);
    } catch {
      setMessages([]);
    }
  }, []);

  const refresh = useCallback(
    async (preferSelectId?: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const [pList, bList, botList] = await Promise.all([
          apiRequest<PlatformDescriptor[]>('/api/v1/im/platforms').catch(() => null),
          apiRequest<ImBindingView[]>('/api/v1/im/bindings'),
          apiRequest<BotOptionDto[]>('/api/v1/bots').catch(() => [] as BotOptionDto[]),
        ]);

        if (Array.isArray(pList) && pList.length > 0) {
          setPlatforms(pList);
        }
        const safeBindings = Array.isArray(bList) ? bList : [];
        setBindings(safeBindings);
        setBots(Array.isArray(botList) ? botList : []);

        const nextId =
          preferSelectId && safeBindings.some((b) => b.id === preferSelectId)
            ? preferSelectId
            : selectedId && safeBindings.some((b) => b.id === selectedId)
              ? selectedId
              : safeBindings[0]?.id ?? null;
        setSelectedId(nextId);
        if (nextId) {
          await loadMessages(nextId);
        } else {
          setMessages([]);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : t('im.errLoad'));
      } finally {
        setLoading(false);
      }

      // Fetch defaults independently so a legacy backend without /defaults never breaks the view
      try {
        const defRes = await apiRequest<ImDefaultsConfig>('/api/v1/im/defaults');
        if (defRes && typeof defRes === 'object') {
          const normalized: ImDefaultsConfig = {
            defaultBotId: defRes.defaultBotId ?? null,
            defaultWorkingDir: defRes.defaultWorkingDir ?? null,
            groupPolicy: defRes.groupPolicy || 'mention_only',
            autoChunk: defRes.autoChunk ?? true,
          };
          setDefaultsCfg(normalized);
          writeCachedDefaults(normalized);
        }
      } catch {
        // Keep cached defaults gracefully
      }
    },
    [loadMessages, selectedId, t],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selected = bindings.find((b) => b.id === selectedId) ?? null;

  useEffect(() => {
    if (!selected) return;
    setTestResult(null);
    setDetailBotId(selected.botId ?? '');
    setDetailWorkingDir(selected.workingDir ?? '');
    const pol = selected.groupPolicy;
    setDetailPolicy(pol === 'always' || pol === 'dm_only' ? pol : 'mention_only');
    void loadMessages(selected.id);
  }, [loadMessages, selected]);

  const botSelectOptions: UiSelectOption[] = useMemo(
    () => [
      { value: '', label: t('im.unassignedAuto') },
      ...bots.map((b) => ({
        value: b.id,
        label: b.name,
        description: b.defaultHarness,
      })),
    ],
    [bots, t],
  );

  const platformSelectOptions: UiSelectOption[] = useMemo(
    () =>
      PLATFORM_CATALOG.map((p) => ({
        value: p.id,
        label: t(`im.cat.${p.id}.name`),
        description: t(`im.cat.${p.id}.transport`),
      })),
    [t],
  );

  const openWizardForPlatform = (platformId: string, existingBinding?: ImBindingView | null) => {
    setWizardPlatform(getCatalogEntry(platformId).id);
    setWizardEditingBinding(existingBinding ?? null);
    setWizardOpen(true);
  };

  const handleSaveWizard = async (payload: ImWizardSubmitPayload) => {
    setWizardSaving(true);
    setError(null);
    try {
      if (payload.targetId) {
        await apiRequest(`/api/v1/im/bindings/${encodeURIComponent(payload.targetId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            botId: payload.botId,
            workingDir: payload.workingDir,
            groupPolicy: payload.groupPolicy,
            ...(payload.credentials !== undefined ? { credentials: payload.credentials } : {}),
          }),
        });
        setWizardOpen(false);
        await refresh(payload.targetId);
      } else {
        const created = await apiRequest<ImBindingView>('/api/v1/im/bindings', {
          method: 'POST',
          body: JSON.stringify({
            platform: payload.platform,
            externalChannelId: payload.externalChannelId,
            botId: payload.botId || undefined,
            workingDir: payload.workingDir || undefined,
            groupPolicy: payload.groupPolicy,
            credentials: payload.credentials,
          }),
        });
        setWizardOpen(false);
        await refresh(created.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('im.errSaveBinding'));
    } finally {
      setWizardSaving(false);
    }
  };

  const handleSaveDefaults = async () => {
    setDefaultsSaving(true);
    setError(null);
    writeCachedDefaults(defaultsCfg);
    try {
      const saved = await apiRequest<ImDefaultsConfig>('/api/v1/im/defaults', {
        method: 'PUT',
        body: JSON.stringify(defaultsCfg),
      });
      if (saved && typeof saved === 'object') {
        setDefaultsCfg(saved);
        writeCachedDefaults(saved);
      }
      setDefaultsSavedAt(Date.now());
    } catch {
      // If remote Java backend does not expose /defaults, local cache is still preserved cleanly
      setDefaultsSavedAt(Date.now());
    } finally {
      setDefaultsSaving(false);
    }
  };

  const handleToggleEnabled = async (b: ImBindingView) => {
    try {
      await apiRequest(`/api/v1/im/bindings/${encodeURIComponent(b.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !b.enabled }),
      });
      await refresh(b.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('im.errUpdateStatus'));
    }
  };

  const handleSaveSelectedRouting = async () => {
    if (!selected) return;
    setSavingRouting(true);
    try {
      await apiRequest(`/api/v1/im/bindings/${encodeURIComponent(selected.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          botId: detailBotId.trim(),
          workingDir: detailWorkingDir.trim(),
          groupPolicy: detailPolicy,
        }),
      });
      await refresh(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('im.errSaveRouting'));
    } finally {
      setSavingRouting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/api/v1/im/bindings/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (selectedId === id) setSelectedId(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('im.errDeleteBinding'));
    }
  };

  const handleSendInbound = async () => {
    if (!selected || !inboundText.trim()) return;
    await apiRequest(`/api/v1/im/bindings/${encodeURIComponent(selected.id)}/inbound`, {
      method: 'POST',
      body: JSON.stringify({
        senderId: inboundSender.trim() || 'im-user',
        text: inboundText.trim(),
      }),
    });
    setInboundText('');
    await loadMessages(selected.id);
  };

  const handleSendOutbound = async () => {
    if (!selected || !outboundText.trim()) return;
    setSendingOutbound(true);
    try {
      await apiRequest<ImMessage[]>(
        `/api/v1/im/bindings/${encodeURIComponent(selected.id)}/outbound`,
        {
          method: 'POST',
          body: JSON.stringify({ text: outboundText.trim() }),
        },
      );
      setOutboundText('');
      await loadMessages(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('im.errSendMessage'));
    } finally {
      setSendingOutbound(false);
    }
  };

  const handleTestConnection = async () => {
    if (!selected) return;
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await apiRequest<ConnectionTestResult>(
        `/api/v1/im/bindings/${encodeURIComponent(selected.id)}/test`,
        { method: 'POST' },
      );
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        mode: 'error',
        detail: err instanceof Error ? err.message : t('im.errTestFailed'),
      });
    } finally {
      setTestingConn(false);
    }
  };

  const countByPlatform = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const b of bindings) {
      const key = normalizePlatformId(b.platform);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [bindings]);

  const maxCharsByPlatform = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of platforms) {
      map[normalizePlatformId(p.platform)] = p.maxMessageChars;
    }
    return map;
  }, [platforms]);

  const groupedPlatforms = useMemo(
    () => [
      {
        key: 'china' as const,
        title: t('im.groupChina'),
        items: PLATFORM_CATALOG.filter((p) => p.group === 'china'),
      },
      {
        key: 'global' as const,
        title: t('im.groupGlobal'),
        items: PLATFORM_CATALOG.filter((p) => p.group === 'global'),
      },
      {
        key: 'local' as const,
        title: t('im.groupLocal'),
        items: PLATFORM_CATALOG.filter((p) => p.group === 'local'),
      },
    ],
    [t],
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<MessageSquare className="h-5 w-5" />}
        title={t('im.title')}
        subtitle={t('im.subtitle')}
        actions={
          <>
            <UiButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void refresh()}
              disabled={loading}
              aria-label={t('im.refresh')}
              className="!h-9 !w-9 !px-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </UiButton>
            <UiButton
              type="button"
              variant="primary"
              size="md"
              onClick={() => openWizardForPlatform('feishu')}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" />
              {t('im.connectChannel')}
            </UiButton>
          </>
        }
      />

      <SetupConciergeCard
        scope="im"
        title={t('im.conciergeTitle')}
        subtitle={t('im.conciergeSubtitle')}
        onCompleted={(result) => {
          void refresh(result.createdId ?? undefined);
        }}
      />

      {error && (
        <div
          className="rounded-xl border px-3 py-2 text-xs"
          style={{
            borderColor: 'var(--mo-border-strong)',
            backgroundColor: 'var(--mo-bg-surface)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          {error}
        </div>
      )}

      {/* 8-Platform Card Gallery */}
      <section className="space-y-3" data-testid="im-platform-gallery">
        {groupedPlatforms.map((grp) => (
          <div key={grp.key} className="space-y-2">
            <div
              className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              {grp.key === 'local' ? (
                <Laptop className="h-3.5 w-3.5" />
              ) : (
                <Globe className="h-3.5 w-3.5" />
              )}
              <span>{grp.title}</span>
              <span className="opacity-60">· {grp.items.length}</span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {grp.items.map((item) => {
                const count = countByPlatform[item.id] ?? 0;
                const charLimit = maxCharsByPlatform[item.id] ?? item.maxChars;
                return (
                  <div
                    key={item.id}
                    data-testid={`im-platform-card-${item.id}`}
                    className="flex flex-col justify-between rounded-2xl border p-3.5 transition-colors"
                    style={{
                      backgroundColor: 'var(--mo-bg-elevated)',
                      borderColor:
                        count > 0 ? 'var(--mo-border-strong)' : 'var(--mo-border-default)',
                    }}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className="text-sm font-medium"
                          style={{ color: 'var(--mo-fg-primary)' }}
                        >
                          {platformLabel(item.id)}
                        </span>
                        <span
                          className="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-bg-surface)',
                            color: count > 0 ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                          }}
                        >
                          {count > 0
                            ? t('im.countBound', { count })
                            : t('im.statusReady')}
                        </span>
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                        {platformTransport(item)}
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 pt-2">
                      <span
                        className="font-mono text-[10px]"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        {t('im.charsPerMsg', { count: charLimit })}
                      </span>
                      <UiButton
                        type="button"
                        variant={count > 0 ? 'secondary' : 'primary'}
                        size="sm"
                        onClick={() => openWizardForPlatform(item.id)}
                        className="gap-1"
                      >
                        <Plus className="h-3 w-3" />
                        {count > 0
                          ? t('im.btnAdd')
                          : t('im.btnConnect')}
                      </UiButton>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      {/* Default IM Routing Settings */}
      <ImDefaultsCard
        defaultsCfg={defaultsCfg}
        setDefaultsCfg={setDefaultsCfg}
        defaultsSaving={defaultsSaving}
        defaultsSavedAt={defaultsSavedAt}
        botSelectOptions={botSelectOptions}
        onSave={() => void handleSaveDefaults()}
      />

      {/* Bound Channels Master-Detail View */}
      <div className="grid gap-4 lg:grid-cols-[310px_1fr]">
        <div
          className="rounded-2xl border p-3"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div
            className="mb-2 flex items-center justify-between px-1 text-xs font-medium"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <span>{t('im.boundChannels')}</span>
            <span>{bindings.length}</span>
          </div>

          {bindings.length === 0 ? (
            <UiEmptyState
              icon={<MessageSquare className="h-5 w-5" />}
              title={t('im.emptyTitle')}
              description={t('im.emptyDesc')}
            />
          ) : (
            <div className="space-y-1.5">
              {bindings.map((b) => {
                const isSel = b.id === selectedId;
                const botName = b.botId ? bots.find((x) => x.id === b.botId)?.name : null;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedId(b.id)}
                    className="w-full cursor-pointer rounded-xl border p-2.5 text-left transition-colors"
                    style={{
                      backgroundColor: isSel ? 'var(--mo-bg-surface)' : 'transparent',
                      borderColor: isSel ? 'var(--mo-border-strong)' : 'var(--mo-border-default)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: b.enabled
                              ? 'var(--mo-fg-primary)'
                              : 'var(--mo-fg-muted)',
                            opacity: b.enabled ? 1 : 0.35,
                          }}
                        />
                        <span
                          className="truncate text-xs font-medium"
                          style={{ color: 'var(--mo-fg-primary)' }}
                        >
                          {b.externalChannelId}
                        </span>
                      </div>
                      <span
                        className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: 'var(--mo-bg-surface)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        {platformLabel(b.platform)}
                      </span>
                    </div>
                    <div
                      className="mt-1 flex items-center justify-between gap-2 text-[11px]"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      <span className="truncate font-mono">
                        {b.credentialsMasked || t('im.simulatedTag')}
                      </span>
                      {botName && <span className="shrink-0 truncate">@{botName}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail Panel */}
        <div
          className="rounded-2xl border p-5"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          {!selected ? (
            <div className="py-12">
              <UiEmptyState
                icon={<MessageSquare className="h-5 w-5" />}
                title={t('im.selectPromptTitle')}
                description={t('im.selectPromptDesc')}
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-b pb-3"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className="text-sm font-medium"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      {platformLabel(selected.platform)}
                    </span>
                    <span className="font-mono text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      {selected.externalChannelId}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('im.sessionLabel')}: {selected.sessionId || 'auto'} ·{' '}
                    {t('im.credentialsLabel')}:{' '}
                    {selected.credentialsMasked || t('im.simulatedSandbox')}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <UiButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => openWizardForPlatform(selected.platform, selected)}
                    className="gap-1.5"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {t('im.editCredentials')}
                  </UiButton>
                  <UiButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleTestConnection()}
                    disabled={testingConn}
                    className="gap-1.5"
                  >
                    <Activity className={`h-3.5 w-3.5 ${testingConn ? 'animate-pulse' : ''}`} />
                    {testingConn
                      ? t('im.testing')
                      : t('im.testConnection')}
                  </UiButton>
                  <UiButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleToggleEnabled(selected)}
                    className="gap-1"
                  >
                    <Power className="h-3 w-3" />
                    {selected.enabled ? t('im.enabled') : t('im.paused')}
                  </UiButton>
                  <UiButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleDelete(selected.id)}
                    aria-label={t('im.deleteBinding')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </UiButton>
                </div>
              </div>

              {testResult && (
                <div
                  data-testid="im-test-result"
                  className="flex items-start gap-2 rounded-xl border px-3 py-2 text-xs"
                  style={{
                    borderColor: testResult.ok ? 'var(--mo-border-strong)' : 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <span className="font-medium">[{testResult.mode}]</span> {testResult.detail}
                  </div>
                </div>
              )}

              {/* Per-Channel Routing Overrides */}
              <div
                className="grid gap-2.5 rounded-xl border p-3 sm:grid-cols-[1fr_1fr_auto]"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <label className="block space-y-1 text-[11px]">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('im.assignedCompanion')}
                  </span>
                  <UiSelect
                    variant="field"
                    value={detailBotId}
                    onChange={setDetailBotId}
                    options={botSelectOptions}
                    ariaLabel={t('im.assignedCompanion')}
                  />
                </label>

                <label className="block space-y-1 text-[11px]">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('im.workingDirectory')}
                  </span>
                  <div className="relative">
                    <UiInput
                      value={detailWorkingDir}
                      onChange={(e) => setDetailWorkingDir(e.target.value)}
                      placeholder="/path/to/repo"
                    />
                  </div>
                </label>

                <div className="flex flex-col justify-between gap-1 text-[11px]">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('im.policyAndSave')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <UiSegmentedControl<GroupPolicy>
                      value={detailPolicy}
                      onChange={setDetailPolicy}
                      options={[
                        { id: 'mention_only', label: '@' },
                        { id: 'always', label: t('im.policyAllShort') },
                        { id: 'dm_only', label: 'DM' },
                      ]}
                    />
                    <UiButton
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => void handleSaveSelectedRouting()}
                      disabled={savingRouting}
                      className="gap-1"
                    >
                      <Save className="h-3 w-3" />
                      {savingRouting ? '...' : t('im.applyBtn')}
                    </UiButton>
                  </div>
                </div>
              </div>

              {/* Message Timeline */}
              <div
                className="max-h-72 space-y-2 overflow-y-auto rounded-xl border p-3"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                {messages.length === 0 ? (
                  <p className="py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('im.noMessages')}
                  </p>
                ) : (
                  messages.map((m) => {
                    const diagnostic = parseDeliveryDiagnostic(m);
                    const statusBadge = getStatusDisplay(m.status, t);
                    return (
                      <div
                        key={m.id}
                        className="rounded-lg border px-3 py-2 text-xs"
                        style={{
                          backgroundColor: 'var(--mo-bg-elevated)',
                          borderColor: diagnostic ? 'rgba(244, 63, 94, 0.35)' : 'var(--mo-border-default)',
                        }}
                      >
                        <div
                          className="flex items-center justify-between gap-2 text-[10px]"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          <span>
                            {m.direction === 'inbound'
                              ? t('im.dirInbound')
                              : t('im.dirOutbound')}{' '}
                            · {m.senderId}
                          </span>
                          <span className={`font-mono ${statusBadge.colorClass}`}>
                            {statusBadge.label} · {new Date(m.createdAt).toLocaleTimeString()}
                          </span>
                        </div>
                        <p
                          className="mt-1 whitespace-pre-wrap"
                          style={{ color: 'var(--mo-fg-primary)' }}
                        >
                          {m.contentText}
                        </p>
                        {diagnostic && (
                          <div className="mt-2 flex items-start gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-400">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="font-medium">
                                {t('im.deliveryErrorTitle')}
                                {diagnostic.errorCode !== undefined ? ` (#${diagnostic.errorCode})` : ''}
                                {diagnostic.scope ? ` · ${diagnostic.scope}` : ''}
                              </div>
                              {diagnostic.hint && <p className="opacity-90">{diagnostic.hint}</p>}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Outbound Composer */}
              <div className="flex gap-2">
                <UiInput
                  value={outboundText}
                  onChange={(e) => setOutboundText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendOutbound();
                    }
                  }}
                  placeholder={t('im.outboundPlaceholder')}
                  className="flex-1"
                />
                <UiButton
                  type="button"
                  variant="primary"
                  size="md"
                  onClick={() => void handleSendOutbound()}
                  disabled={!outboundText.trim() || sendingOutbound}
                  className="gap-1.5"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingOutbound ? t('im.sending') : t('im.sendBtn')}
                </UiButton>
              </div>

              {/* Collapsible Webhook Inbound Debug Accordion */}
              <div
                className="rounded-xl border"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <button
                  type="button"
                  onClick={() => setDebugOpen((v) => !v)}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-xs font-medium"
                  style={{ color: 'var(--mo-fg-secondary)' }}
                >
                  <span>
                    {t('im.debugTitle')}
                  </span>
                  {debugOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
                {debugOpen && (
                  <div
                    className="space-y-2 border-t p-3"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <div className="grid gap-2 sm:grid-cols-[160px_1fr_auto]">
                      <UiInput
                        value={inboundSender}
                        onChange={(e) => setInboundSender(e.target.value)}
                        placeholder="sender"
                      />
                      <UiInput
                        value={inboundText}
                        onChange={(e) => setInboundText(e.target.value)}
                        placeholder={t('im.debugInboundPlaceholder')}
                      />
                      <UiButton
                        type="button"
                        variant="secondary"
                        size="md"
                        onClick={() => void handleSendInbound()}
                        disabled={!inboundText.trim()}
                      >
                        {t('im.debugSimulateBtn')}
                      </UiButton>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Structured Per-Platform Credential Wizard Modal */}
      <ImConnectWizardModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        initialPlatform={wizardPlatform}
        editingBinding={wizardEditingBinding}
        defaultsCfg={defaultsCfg}
        platformSelectOptions={platformSelectOptions}
        botSelectOptions={botSelectOptions}
        saving={wizardSaving}
        platformLabel={platformLabel}
        platformTransport={platformTransport}
        onSubmit={handleSaveWizard}
      />
    </div>
  );
}
