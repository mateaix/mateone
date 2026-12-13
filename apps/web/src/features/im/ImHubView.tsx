import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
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

export function ImHubView() {
  const { locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const isKo = locale.startsWith('ko');
  const tr = useCallback(
    (en: string, zh: string, ko?: string) => (isZh ? zh : isKo ? ko ?? en : en),
    [isZh, isKo],
  );

  const platformLabel = useCallback(
    (platform: string) => {
      const entry = getCatalogEntry(platform);
      return isZh ? entry.labelZh : isKo ? entry.labelKo : entry.labelEn;
    },
    [isZh, isKo],
  );

  const platformTransport = useCallback(
    (entry: PlatformCatalogEntry) =>
      isZh ? entry.transportZh : isKo ? entry.transportKo : entry.transportEn,
    [isZh, isKo],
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
        setError(err instanceof Error ? err.message : tr('Failed to load IM channels', '加载 IM 渠道失败', 'IM 채널을 불러오지 못했습니다'));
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
    [loadMessages, selectedId, tr],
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
      { value: '', label: tr('Unassigned (Auto)', '未指定（自动匹配）', '미지정 (자동)') },
      ...bots.map((b) => ({
        value: b.id,
        label: b.name,
        description: b.defaultHarness,
      })),
    ],
    [bots, tr],
  );

  const platformSelectOptions: UiSelectOption[] = useMemo(
    () =>
      PLATFORM_CATALOG.map((p) => ({
        value: p.id,
        label: isZh ? p.labelZh : isKo ? p.labelKo : p.labelEn,
        description: isZh ? p.transportZh : isKo ? p.transportKo : p.transportEn,
      })),
    [isZh, isKo],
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
      setError(err instanceof Error ? err.message : tr('Failed to save channel binding', '保存渠道绑定失败', '채널 바인딩 저장 실패'));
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
      setError(err instanceof Error ? err.message : tr('Failed to update status', '更新状态失败', '상태 업데이트 실패'));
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
      setError(err instanceof Error ? err.message : tr('Failed to save channel routing', '保存渠道路由失败', '채널 라우팅 저장 실패'));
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
      setError(err instanceof Error ? err.message : tr('Failed to delete binding', '删除绑定失败', '바인딩 삭제 실패'));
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
      setError(err instanceof Error ? err.message : tr('Failed to send message', '发送消息失败', '메시지 전송 실패'));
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
        detail: err instanceof Error ? err.message : tr('Test failed', '测试失败', '테스트 실패'),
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
        title: tr('China Ecosystem', '国内主流生态', '중국 메신저'),
        items: PLATFORM_CATALOG.filter((p) => p.group === 'china'),
      },
      {
        key: 'global' as const,
        title: tr('Global Platforms', '海外工作流生态', '글로벌 메신저'),
        items: PLATFORM_CATALOG.filter((p) => p.group === 'global'),
      },
      {
        key: 'local' as const,
        title: tr('Native Device Bridge', '本机系统直连', '로컬 기기 브리지'),
        items: PLATFORM_CATALOG.filter((p) => p.group === 'local'),
      },
    ],
    [tr],
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<MessageSquare className="h-5 w-5" />}
        title={tr('IM Bots & Messaging Gateway', 'IM 机器人与消息网关', 'IM 봇 및 메시징 게이트웨이')}
        subtitle={tr(
          '8 platforms with real Webhook / OpenAPI / iLink / AppleScript delivery, auto-chunking, and offline persistence.',
          '覆盖 8 大通信平台（Webhook / OpenAPI / iLink / iMessage AppleScript），支持智能分段与纯本地离线运行。',
          '8개 플랫폼(Webhook / OpenAPI / iLink / iMessage) 지원, 자동 분할 및 로컬 오프라인 영구 저장.',
        )}
        actions={
          <>
            <UiButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void refresh()}
              disabled={loading}
              aria-label={tr('Refresh', '刷新', '새로 고침')}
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
              {tr('Connect Channel', '接入新渠道', '채널 연결')}
            </UiButton>
          </>
        }
      />

      <SetupConciergeCard
        scope="im"
        title={tr('Conversational IM Setup Agent', '对话式 IM 接入助手', '대화형 IM 설정 에이전트')}
        subtitle={tr(
          'Paste any webhook URL, Bot Token, AppId/Secret, or phone/Apple ID — detects platform and tests live connectivity.',
          '用自然语言粘贴任意 Webhook、Bot Token、应用凭证或 iMessage 账号 — 自动识别平台并完成绑定测试。',
          'Webhook URL, Bot 토큰 또는 계정을 붙여넣으면 플랫폼을 자동 감지해 연결 테스트까지 완료합니다.',
        )}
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
                            ? tr(`${count} bound`, `${count} 已绑定`, `${count} 연결됨`)
                            : tr('Ready', '可接入', '준비됨')}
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
                        {charLimit} chars/msg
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
                          ? tr('Add', '新增', '추가')
                          : tr('Connect', '接入', '연결')}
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
        tr={tr}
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
            <span>{tr('Bound Channels', '已绑定渠道', '연결된 채널')}</span>
            <span>{bindings.length}</span>
          </div>

          {bindings.length === 0 ? (
            <UiEmptyState
              icon={<MessageSquare className="h-5 w-5" />}
              title={tr('No bound IM channels yet', '暂未绑定任何 IM 渠道', '아직 연결된 채널이 없습니다')}
              description={tr(
                'Pick a platform card above or paste credentials into the setup bar.',
                '点击上方 8 大平台卡片中的「接入」，或在上方输入框粘贴凭证。',
                '위 플랫폼 카드에서 연결을 누르거나 설정 창에 자격 증명을 입력하세요.',
              )}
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
                        {b.credentialsMasked || tr('simulated', '沙盒模拟', '시뮬레이션')}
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
                title={tr('Select an IM channel', '请选择一个 IM 渠道', 'IM 채널을 선택하세요')}
                description={tr(
                  'Test connectivity, configure companion routing, and inspect inbound/outbound logs.',
                  '在此测试真实连通性、配置伙伴/工作目录路由，或发送跨端消息。',
                  '연결 테스트, 동반자 라우팅 설정, 송수신 로그 확인을 할 수 있습니다.',
                )}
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
                    {tr('Session', '会话', '세션')}: {selected.sessionId || 'auto'} ·{' '}
                    {tr('Credentials', '凭证', '자격 증명')}:{' '}
                    {selected.credentialsMasked || tr('Simulated Sandbox', '未填写（模拟沙盒）', '시뮬레이션 모드')}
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
                    {tr('Edit Credentials', '更新凭证', '자격 증명 수정')}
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
                      ? tr('Testing...', '测试中...', '테스트 중...')
                      : tr('Test Connection', '测试连通性', '연결 테스트')}
                  </UiButton>
                  <UiButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleToggleEnabled(selected)}
                    className="gap-1"
                  >
                    <Power className="h-3 w-3" />
                    {selected.enabled ? tr('Enabled', '已启用', '활성') : tr('Paused', '已停用', '일시중지')}
                  </UiButton>
                  <UiButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleDelete(selected.id)}
                    aria-label={tr('Delete binding', '删除绑定', '바인딩 삭제')}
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
                    {tr('Assigned Companion', '绑定伙伴', '담당 동반자')}
                  </span>
                  <UiSelect
                    variant="field"
                    value={detailBotId}
                    onChange={setDetailBotId}
                    options={botSelectOptions}
                    ariaLabel={tr('Assigned Companion', '绑定伙伴', '담당 동반자')}
                  />
                </label>

                <label className="block space-y-1 text-[11px]">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>
                    {tr('Working Directory', '绑定工作目录', '작업 디렉토리')}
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
                    {tr('Policy & Save', '策略与保存', '정책 및 저장')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <UiSegmentedControl<GroupPolicy>
                      value={detailPolicy}
                      onChange={setDetailPolicy}
                      options={[
                        { id: 'mention_only', label: '@' },
                        { id: 'always', label: tr('All', '全', '전체') },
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
                      {savingRouting ? '...' : tr('Apply', '应用', '적용')}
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
                    {tr(
                      'No messages recorded for this channel yet. Send a test message below.',
                      '该渠道暂无消息流水，可在下方发送测试消息。',
                      '이 채널에 기록된 메시지가 없습니다. 아래에서 테스트 메시지를 보내보세요.',
                    )}
                  </p>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-lg border px-3 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--mo-bg-elevated)',
                        borderColor: 'var(--mo-border-default)',
                      }}
                    >
                      <div
                        className="flex items-center justify-between gap-2 text-[10px]"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        <span>
                          {m.direction === 'inbound'
                            ? tr('INBOUND', '收到入站', '수신')
                            : tr('OUTBOUND', '已发出站', '발신')}{' '}
                          · {m.senderId}
                        </span>
                        <span className="font-mono">
                          {m.status} · {new Date(m.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <p
                        className="mt-1 whitespace-pre-wrap"
                        style={{ color: 'var(--mo-fg-primary)' }}
                      >
                        {m.contentText}
                      </p>
                    </div>
                  ))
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
                  placeholder={tr(
                    'Send message (auto-chunked & persisted via local or remote gateway)...',
                    '输入测试回复内容，自动按平台上限分段并推送...',
                    '메시지 입력 (플랫폼 한도에 맞춰 자동 분할 및 전송)...',
                  )}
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
                  {sendingOutbound ? tr('Sending...', '发送中...', '전송 중...') : tr('Send', '发送', '전송')}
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
                    {tr(
                      'Developer Webhook Inbound Simulator',
                      '开发者调试 · 入站 Webhook 模拟',
                      '개발자 도구 · 인바운드 웹훅 시뮬레이터',
                    )}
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
                        placeholder={tr('Simulate inbound webhook text...', '输入模拟入站消息文本...', '수신 메시지 시뮬레이션...')}
                      />
                      <UiButton
                        type="button"
                        variant="secondary"
                        size="md"
                        onClick={() => void handleSendInbound()}
                        disabled={!inboundText.trim()}
                      >
                        {tr('Simulate', '模拟入站', '시뮬레이션')}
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
        isZh={isZh}
        isKo={isKo}
        tr={tr}
        platformLabel={platformLabel}
        platformTransport={platformTransport}
        onSubmit={handleSaveWizard}
      />
    </div>
  );
}
