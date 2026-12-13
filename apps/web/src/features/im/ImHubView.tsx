import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FolderGit2,
  Globe,
  KeyRound,
  Laptop,
  MessageSquare,
  Plus,
  Power,
  RefreshCw,
  Save,
  Send,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { SetupConciergeCard } from '../../components/SetupConciergeCard';
import {
  UiButton,
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSegmentedControl,
  UiSelect,
  type UiSelectOption,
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
  sessionId: string;
  botId: string | null;
  workingDir: string | null;
  groupPolicy: string;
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
  externalMessageId: string;
  senderId: string;
  contentText: string;
  status: string;
  createdAt: number;
}

interface ConnectionTestResult {
  ok: boolean;
  mode: string;
  detail: string;
}

interface ImDefaultsConfig {
  defaultBotId: string | null;
  defaultWorkingDir: string | null;
  groupPolicy: string;
  autoChunk: boolean;
}

interface BotOptionDto {
  id: string;
  name: string;
  defaultHarness?: string;
}

type PlatformGroup = 'china' | 'global' | 'local';
type GroupPolicy = 'mention_only' | 'always' | 'dm_only';
type WizardAuthMode = 'webhook' | 'openapi' | 'corp' | 'bot' | 'ilink' | 'imessage_live' | 'imessage_sim';

interface PlatformCatalogEntry {
  id: string;
  group: PlatformGroup;
  maxChars: number;
  labelEn: string;
  labelZh: string;
  labelKo: string;
  transportEn: string;
  transportZh: string;
  transportKo: string;
  channelPlaceholder: string;
  defaultMode: WizardAuthMode;
  modes: { id: WizardAuthMode; labelEn: string; labelZh: string; labelKo: string }[];
}

const PLATFORM_CATALOG: PlatformCatalogEntry[] = [
  {
    id: 'feishu',
    group: 'china',
    maxChars: 4000,
    labelEn: 'Feishu / Lark',
    labelZh: '飞书 / Lark',
    labelKo: '페이수 / Lark',
    transportEn: 'Webhook HMAC · OpenAPI App',
    transportZh: 'Webhook 加签 · OpenAPI 应用',
    transportKo: 'Webhook HMAC · OpenAPI 앱',
    channelPlaceholder: 'oc_group_12345 / dev-ops',
    defaultMode: 'webhook',
    modes: [
      { id: 'webhook', labelEn: 'Webhook', labelZh: '群机器人 Webhook', labelKo: '웹훅' },
      { id: 'openapi', labelEn: 'OpenAPI App', labelZh: '自建应用 OpenAPI', labelKo: 'OpenAPI 앱' },
    ],
  },
  {
    id: 'dingtalk',
    group: 'china',
    maxChars: 4000,
    labelEn: 'DingTalk',
    labelZh: '钉钉',
    labelKo: '딩톡 (DingTalk)',
    transportEn: 'Signed Webhook · Corp App',
    transportZh: '加签 Webhook · 企业应用',
    transportKo: '서명 Webhook · 기업 앱',
    channelPlaceholder: 'duty-alerts / cid_xxx',
    defaultMode: 'webhook',
    modes: [
      { id: 'webhook', labelEn: 'Webhook + HMAC', labelZh: 'Webhook 加签', labelKo: '웹훅 + HMAC' },
      { id: 'corp', labelEn: 'Corp App', labelZh: '企业内部应用', labelKo: '기업 앱' },
    ],
  },
  {
    id: 'wecom',
    group: 'china',
    maxChars: 4000,
    labelEn: 'WeCom',
    labelZh: '企业微信',
    labelKo: '위컴 (WeCom)',
    transportEn: 'Group Webhook · Corp API',
    transportZh: '群机器人 Webhook · 企业自建应用',
    transportKo: '그룹 웹훅 · 기업 API',
    channelPlaceholder: 'eng-ops / @all',
    defaultMode: 'webhook',
    modes: [
      { id: 'webhook', labelEn: 'Webhook', labelZh: '群机器人 Webhook', labelKo: '웹훅' },
      { id: 'corp', labelEn: 'Corp API', labelZh: '企业微信应用 API', labelKo: '기업 API' },
    ],
  },
  {
    id: 'wechat',
    group: 'china',
    maxChars: 4000,
    labelEn: 'Personal WeChat (iLink)',
    labelZh: '个人微信 (iLink)',
    labelKo: '개인 위챗 (iLink)',
    transportEn: 'iLink Sidecar Gateway · Bearer Token',
    transportZh: 'iLink 协议网关 · Bearer Token',
    transportKo: 'iLink 게이트웨이 · Bearer 토큰',
    channelPlaceholder: 'wxid_channel / direct-contact',
    defaultMode: 'ilink',
    modes: [
      { id: 'ilink', labelEn: 'iLink Gateway', labelZh: 'iLink 网关接入', labelKo: 'iLink 게이트웨이' },
    ],
  },
  {
    id: 'slack',
    group: 'global',
    maxChars: 4000,
    labelEn: 'Slack',
    labelZh: 'Slack',
    labelKo: 'Slack',
    transportEn: 'Incoming Webhook · Bot Token',
    transportZh: 'Incoming Webhook · Bot Token',
    transportKo: '웹훅 · Bot 토큰',
    channelPlaceholder: '#eng-ops / C01234567',
    defaultMode: 'webhook',
    modes: [
      { id: 'webhook', labelEn: 'Webhook', labelZh: 'Webhook URL', labelKo: '웹훅' },
      { id: 'bot', labelEn: 'Bot Token', labelZh: 'Bot Token (xoxb)', labelKo: 'Bot 토큰' },
    ],
  },
  {
    id: 'telegram',
    group: 'global',
    maxChars: 4096,
    labelEn: 'Telegram',
    labelZh: 'Telegram',
    labelKo: 'Telegram',
    transportEn: 'Bot API · Auto-Chunk 4096',
    transportZh: 'Bot API · 4096 字符自动分段',
    transportKo: 'Bot API · 4096자 자동 분할',
    channelPlaceholder: '@ops_channel or -1001234567890',
    defaultMode: 'bot',
    modes: [
      { id: 'bot', labelEn: 'Bot Token', labelZh: 'Bot API Token', labelKo: 'Bot 토큰' },
    ],
  },
  {
    id: 'discord',
    group: 'global',
    maxChars: 2000,
    labelEn: 'Discord',
    labelZh: 'Discord',
    labelKo: 'Discord',
    transportEn: 'Webhook · Bot Token (2000-char chunk)',
    transportZh: 'Webhook · Bot Token (2000 字符分段)',
    transportKo: '웹훅 · Bot 토큰 (2000자 분할)',
    channelPlaceholder: '123456789012345678 / #dev',
    defaultMode: 'webhook',
    modes: [
      { id: 'webhook', labelEn: 'Webhook', labelZh: '频道 Webhook', labelKo: '웹훅' },
      { id: 'bot', labelEn: 'Bot Token', labelZh: 'Discord Bot Token', labelKo: 'Bot 토큰' },
    ],
  },
  {
    id: 'imessage',
    group: 'local',
    maxChars: 4000,
    labelEn: 'iMessage (macOS)',
    labelZh: 'iMessage (macOS 本地)',
    labelKo: 'iMessage (macOS 로컬)',
    transportEn: 'macOS Messages.app AppleScript · Local Bridge',
    transportZh: 'macOS 信息 App AppleScript 本地桥接',
    transportKo: 'macOS 메시지 AppleScript 로컬 브리지',
    channelPlaceholder: '+15550102030 or apple@icloud.com',
    defaultMode: 'imessage_live',
    modes: [
      { id: 'imessage_live', labelEn: 'macOS Messages.app', labelZh: 'macOS 实机发送', labelKo: 'macOS 실시간' },
      { id: 'imessage_sim', labelEn: 'Sandbox Simulated', labelZh: '沙盒模拟模式', labelKo: '샌드박스 시뮬레이션' },
    ],
  },
];

const DEFAULT_IM_CONFIG: ImDefaultsConfig = {
  defaultBotId: null,
  defaultWorkingDir: null,
  groupPolicy: 'mention_only',
  autoChunk: true,
};

const IM_DEFAULTS_LS_KEY = 'mateone.im.defaults.v1';

function normalizePlatformId(platform: string): string {
  const clean = platform.trim().toLowerCase();
  return clean === 'ilink' ? 'wechat' : clean;
}

function getCatalogEntry(platform: string): PlatformCatalogEntry {
  const norm = normalizePlatformId(platform);
  return PLATFORM_CATALOG.find((p) => p.id === norm) ?? PLATFORM_CATALOG[0];
}

function readCachedDefaults(): ImDefaultsConfig {
  try {
    const raw = localStorage.getItem(IM_DEFAULTS_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ImDefaultsConfig>;
      return {
        defaultBotId: parsed.defaultBotId ?? null,
        defaultWorkingDir: parsed.defaultWorkingDir ?? null,
        groupPolicy: parsed.groupPolicy ?? 'mention_only',
        autoChunk: parsed.autoChunk ?? true,
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_IM_CONFIG;
}

function writeCachedDefaults(cfg: ImDefaultsConfig): void {
  try {
    localStorage.setItem(IM_DEFAULTS_LS_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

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

  // Structured credential wizard modal (create or edit)
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardTargetId, setWizardTargetId] = useState<string | null>(null);
  const [wizardPlatform, setWizardPlatform] = useState('feishu');
  const [wizardChannel, setWizardChannel] = useState('');
  const [wizardMode, setWizardMode] = useState<WizardAuthMode>('webhook');
  const [wizardWebhookUrl, setWizardWebhookUrl] = useState('');
  const [wizardSecret, setWizardSecret] = useState('');
  const [wizardAppId, setWizardAppId] = useState('');
  const [wizardAppSecret, setWizardAppSecret] = useState('');
  const [wizardCorpId, setWizardCorpId] = useState('');
  const [wizardAgentId, setWizardAgentId] = useState('');
  const [wizardToParty, setWizardToParty] = useState('');
  const [wizardBotToken, setWizardBotToken] = useState('');
  const [wizardAppToken, setWizardAppToken] = useState('');
  const [wizardApiBase, setWizardApiBase] = useState('');
  const [wizardGuildId, setWizardGuildId] = useState('');
  const [wizardAccountId, setWizardAccountId] = useState('');
  const [wizardRawJson, setWizardRawJson] = useState('');
  const [wizardBotId, setWizardBotId] = useState('');
  const [wizardWorkingDir, setWizardWorkingDir] = useState('');
  const [wizardGroupPolicy, setWizardGroupPolicy] = useState<GroupPolicy>('mention_only');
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
    const entry = getCatalogEntry(platformId);
    setWizardTargetId(existingBinding?.id ?? null);
    setWizardPlatform(entry.id);
    setWizardChannel(existingBinding?.externalChannelId ?? '');
    setWizardMode(entry.defaultMode);
    setWizardWebhookUrl('');
    setWizardSecret('');
    setWizardAppId('');
    setWizardAppSecret('');
    setWizardCorpId('');
    setWizardAgentId('');
    setWizardToParty('');
    setWizardBotToken('');
    setWizardAppToken('');
    setWizardApiBase('');
    setWizardGuildId('');
    setWizardAccountId('');
    setWizardRawJson('');
    setWizardBotId(existingBinding?.botId ?? defaultsCfg.defaultBotId ?? '');
    setWizardWorkingDir(existingBinding?.workingDir ?? defaultsCfg.defaultWorkingDir ?? '');
    const gp = (existingBinding?.groupPolicy ?? defaultsCfg.groupPolicy) as GroupPolicy;
    setWizardGroupPolicy(gp === 'always' || gp === 'dm_only' ? gp : 'mention_only');
    setWizardOpen(true);
  };

  const buildSerializedCredentials = (): string | undefined => {
    if (wizardRawJson.trim()) {
      return wizardRawJson.trim();
    }
    const hook = wizardWebhookUrl.trim();
    const secret = wizardSecret.trim();
    switch (wizardPlatform) {
      case 'feishu':
      case 'dingtalk': {
        if (wizardMode === 'webhook') {
          if (!hook) return undefined;
          return secret ? JSON.stringify({ webhookUrl: hook, secret }) : hook;
        }
        if (!wizardAppId.trim() || !wizardAppSecret.trim()) return undefined;
        return JSON.stringify({
          appId: wizardAppId.trim(),
          appSecret: wizardAppSecret.trim(),
        });
      }
      case 'wecom': {
        if (wizardMode === 'webhook') {
          return hook || undefined;
        }
        if (!wizardCorpId.trim() || !wizardAppSecret.trim()) return undefined;
        return JSON.stringify({
          corpId: wizardCorpId.trim(),
          corpSecret: wizardAppSecret.trim(),
          ...(wizardAgentId.trim() ? { agentId: wizardAgentId.trim() } : {}),
          ...(wizardToParty.trim() ? { toParty: wizardToParty.trim() } : {}),
        });
      }
      case 'wechat': {
        if (!hook) return undefined;
        if (!wizardBotToken.trim() && !wizardAccountId.trim()) {
          return hook;
        }
        return JSON.stringify({
          gatewayUrl: hook,
          ...(wizardBotToken.trim() ? { token: wizardBotToken.trim() } : {}),
          ...(wizardAccountId.trim() ? { accountId: wizardAccountId.trim() } : {}),
        });
      }
      case 'slack': {
        if (wizardMode === 'webhook') return hook || undefined;
        if (!wizardBotToken.trim()) return undefined;
        return wizardAppToken.trim()
          ? JSON.stringify({ botToken: wizardBotToken.trim(), appToken: wizardAppToken.trim() })
          : wizardBotToken.trim();
      }
      case 'telegram': {
        if (!wizardBotToken.trim()) return undefined;
        return wizardApiBase.trim()
          ? JSON.stringify({ botToken: wizardBotToken.trim(), apiBase: wizardApiBase.trim() })
          : wizardBotToken.trim();
      }
      case 'discord': {
        if (wizardMode === 'webhook') return hook || undefined;
        if (!wizardBotToken.trim()) return undefined;
        return wizardGuildId.trim()
          ? JSON.stringify({ botToken: wizardBotToken.trim(), guildId: wizardGuildId.trim() })
          : wizardBotToken.trim();
      }
      case 'imessage':
        return JSON.stringify({
          mode: wizardMode === 'imessage_sim' ? 'simulated' : 'live',
        });
      default:
        return hook || wizardBotToken.trim() || undefined;
    }
  };

  const handleSaveWizard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wizardChannel.trim() && !wizardTargetId) return;
    setWizardSaving(true);
    setError(null);
    const credentials = buildSerializedCredentials();
    try {
      if (wizardTargetId) {
        await apiRequest(`/api/v1/im/bindings/${encodeURIComponent(wizardTargetId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            botId: wizardBotId.trim() || '',
            workingDir: wizardWorkingDir.trim() || '',
            groupPolicy: wizardGroupPolicy,
            ...(credentials !== undefined ? { credentials } : {}),
          }),
        });
        setWizardOpen(false);
        await refresh(wizardTargetId);
      } else {
        const created = await apiRequest<ImBindingView>('/api/v1/im/bindings', {
          method: 'POST',
          body: JSON.stringify({
            platform: wizardPlatform,
            externalChannelId: wizardChannel.trim(),
            botId: wizardBotId.trim() || undefined,
            workingDir: wizardWorkingDir.trim() || undefined,
            groupPolicy: wizardGroupPolicy,
            credentials,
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

  const selectedEntry = getCatalogEntry(wizardPlatform);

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
      <section
        data-testid="im-defaults-card"
        className="rounded-2xl border p-4"
        style={{
          backgroundColor: 'var(--mo-bg-elevated)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4" style={{ color: 'var(--mo-fg-secondary)' }} />
            <div>
              <h3 className="text-sm font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                {tr('Default Routing & Session Policy', 'IM 默认路由与会话策略', '기본 라우팅 및 세션 정책')}
              </h3>
              <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {tr(
                  'Applied automatically when new IM channels are bound.',
                  '新接入 IM 渠道时默认继承此伙伴、工作区目录与群聊响应策略。',
                  '새 IM 채널을 연결할 때 기본 동반자·작업 폴더·그룹 정책으로 적용됩니다.',
                )}
              </p>
            </div>
          </div>
          <UiButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void handleSaveDefaults()}
            disabled={defaultsSaving}
            className="gap-1.5"
          >
            {defaultsSavedAt && !defaultsSaving ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {defaultsSaving
              ? tr('Saving...', '保存中...', '저장 중...')
              : defaultsSavedAt
                ? tr('Saved', '已保存', '저장됨')
                : tr('Save Defaults', '保存默认配置', '기본값 저장')}
          </UiButton>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block space-y-1 text-xs">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>
              {tr('Default Companion', '默认响应伙伴', '기본 동반자')}
            </span>
            <UiSelect
              variant="field"
              value={defaultsCfg.defaultBotId ?? ''}
              onChange={(val) =>
                setDefaultsCfg((prev) => ({ ...prev, defaultBotId: val || null }))
              }
              options={botSelectOptions}
              ariaLabel={tr('Default Companion', '默认响应伙伴', '기본 동반자')}
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>
              {tr('Default Working Directory', '默认工作目录', '기본 작업 디렉토리')}
            </span>
            <UiInput
              value={defaultsCfg.defaultWorkingDir ?? ''}
              onChange={(e) =>
                setDefaultsCfg((prev) => ({
                  ...prev,
                  defaultWorkingDir: e.target.value || null,
                }))
              }
              placeholder="/path/to/workspace"
            />
          </label>

          <div className="space-y-1 text-xs">
            <span className="block" style={{ color: 'var(--mo-fg-secondary)' }}>
              {tr('Group Reply Policy', '群聊触发策略', '그룹 응답 정책')}
            </span>
            <UiSegmentedControl<GroupPolicy>
              value={
                defaultsCfg.groupPolicy === 'always' || defaultsCfg.groupPolicy === 'dm_only'
                  ? defaultsCfg.groupPolicy
                  : 'mention_only'
              }
              onChange={(val) => setDefaultsCfg((prev) => ({ ...prev, groupPolicy: val }))}
              options={[
                { id: 'mention_only', label: tr('@Mention', '@触发', '@멘션') },
                { id: 'always', label: tr('Always', '全量', '항상') },
                { id: 'dm_only', label: tr('DM Only', '仅私聊', 'DM만') },
              ]}
            />
          </div>

          <div className="space-y-1 text-xs">
            <span className="block" style={{ color: 'var(--mo-fg-secondary)' }}>
              {tr('Auto-Chunk Long Replies', '超长消息自动分段', '긴 응답 자동 분할')}
            </span>
            <UiSegmentedControl<'on' | 'off'>
              value={defaultsCfg.autoChunk ? 'on' : 'off'}
              onChange={(val) =>
                setDefaultsCfg((prev) => ({ ...prev, autoChunk: val === 'on' }))
              }
              options={[
                { id: 'on', label: tr('Enabled', '开启', '활성') },
                { id: 'off', label: tr('Off', '关闭', '끔') },
              ]}
            />
          </div>
        </div>
      </section>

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
      <UiModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title={
          wizardTargetId
            ? tr(`Configure ${platformLabel(wizardPlatform)}`, `配置 ${platformLabel(wizardPlatform)} 凭证`, `${platformLabel(wizardPlatform)} 설정`)
            : tr('Connect IM Channel', '接入 IM 渠道', 'IM 채널 연결')
        }
        subtitle={platformTransport(selectedEntry)}
        size="lg"
      >
        <form onSubmit={(e) => void handleSaveWizard(e)} className="space-y-3.5">
          {!wizardTargetId && (
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>
                {tr('Platform', 'IM 平台', '플랫폼')}
              </span>
              <UiSelect
                variant="field"
                value={wizardPlatform}
                onChange={(val) => {
                  const next = getCatalogEntry(val);
                  setWizardPlatform(next.id);
                  setWizardMode(next.defaultMode);
                }}
                options={platformSelectOptions}
                ariaLabel={tr('Platform', 'IM 平台', '플랫폼')}
              />
            </label>
          )}

          <label className="block space-y-1 text-xs">
            <span style={{ color: 'var(--mo-fg-secondary)' }}>
              {tr('Channel / Group / Recipient ID', '外部群聊 / 频道 / 接收账号 ID', '채널 / 그룹 / 수신자 ID')}
            </span>
            <UiInput
              value={wizardChannel}
              onChange={(e) => setWizardChannel(e.target.value)}
              placeholder={selectedEntry.channelPlaceholder}
              disabled={Boolean(wizardTargetId)}
              required={!wizardTargetId}
            />
          </label>

          {selectedEntry.modes.length > 1 && (
            <div className="space-y-1 text-xs">
              <span className="block" style={{ color: 'var(--mo-fg-secondary)' }}>
                {tr('Authentication Mode', '认证接入方式', '인증 방식')}
              </span>
              <UiSegmentedControl<WizardAuthMode>
                value={
                  selectedEntry.modes.some((m) => m.id === wizardMode)
                    ? wizardMode
                    : selectedEntry.defaultMode
                }
                onChange={setWizardMode}
                options={selectedEntry.modes.map((m) => ({
                  id: m.id,
                  label: isZh ? m.labelZh : isKo ? m.labelKo : m.labelEn,
                }))}
              />
            </div>
          )}

          {/* Platform-specific credential inputs */}
          {(wizardPlatform === 'feishu' || wizardPlatform === 'dingtalk') &&
            wizardMode === 'webhook' && (
              <div className="space-y-2.5">
                <label className="block space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-secondary)' }}>
                    {tr('Webhook URL (optional for sandbox)', 'Webhook 地址（留空则为沙盒模拟）', 'Webhook URL (비우면 시뮬레이션)')}
                  </span>
                  <UiInput
                    value={wizardWebhookUrl}
                    onChange={(e) => setWizardWebhookUrl(e.target.value)}
                    placeholder={
                      wizardPlatform === 'feishu'
                        ? 'https://open.feishu.cn/open-apis/bot/v2/hook/...'
                        : 'https://oapi.dingtalk.com/robot/send?access_token=...'
                    }
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-secondary)' }}>
                    {tr('HMAC Signing Secret (optional)', '加签密钥 Secret（可选）', 'HMAC 서명 시크릿 (선택)')}
                  </span>
                  <UiInput
                    type="password"
                    value={wizardSecret}
                    onChange={(e) => setWizardSecret(e.target.value)}
                    placeholder="SEC... / signing secret"
                  />
                </label>
              </div>
            )}

          {(wizardPlatform === 'feishu' || wizardPlatform === 'dingtalk') &&
            (wizardMode === 'openapi' || wizardMode === 'corp') && (
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-secondary)' }}>App ID</span>
                  <UiInput
                    value={wizardAppId}
                    onChange={(e) => setWizardAppId(e.target.value)}
                    placeholder="cli_xxx / ding_xxx"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-secondary)' }}>App Secret</span>
                  <UiInput
                    type="password"
                    value={wizardAppSecret}
                    onChange={(e) => setWizardAppSecret(e.target.value)}
                    placeholder="app secret"
                  />
                </label>
              </div>
            )}

          {wizardPlatform === 'wecom' && wizardMode === 'webhook' && (
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>
                {tr('WeCom Webhook URL', '企业微信群机器人 Webhook 地址', 'WeCom Webhook URL')}
              </span>
              <UiInput
                value={wizardWebhookUrl}
                onChange={(e) => setWizardWebhookUrl(e.target.value)}
                placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
              />
            </label>
          )}

          {wizardPlatform === 'wecom' && wizardMode === 'corp' && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>Corp ID</span>
                <UiInput
                  value={wizardCorpId}
                  onChange={(e) => setWizardCorpId(e.target.value)}
                  placeholder="ww..."
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>Corp Secret</span>
                <UiInput
                  type="password"
                  value={wizardAppSecret}
                  onChange={(e) => setWizardAppSecret(e.target.value)}
                  placeholder="corp secret"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>Agent ID</span>
                <UiInput
                  value={wizardAgentId}
                  onChange={(e) => setWizardAgentId(e.target.value)}
                  placeholder="1000002"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>
                  {tr('Department ID (optional)', '部门 ID toParty（可选）', '부서 ID (선택)')}
                </span>
                <UiInput
                  value={wizardToParty}
                  onChange={(e) => setWizardToParty(e.target.value)}
                  placeholder="1"
                />
              </label>
            </div>
          )}

          {wizardPlatform === 'wechat' && (
            <div className="space-y-2.5">
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>
                  {tr('iLink Sidecar Gateway URL', 'iLink 协议网关地址', 'iLink 게이트웨이 URL')}
                </span>
                <UiInput
                  value={wizardWebhookUrl}
                  onChange={(e) => setWizardWebhookUrl(e.target.value)}
                  placeholder="http://127.0.0.1:8099/ilink/send"
                />
              </label>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-secondary)' }}>Bearer Token</span>
                  <UiInput
                    type="password"
                    value={wizardBotToken}
                    onChange={(e) => setWizardBotToken(e.target.value)}
                    placeholder="optional gateway token"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-secondary)' }}>Account ID</span>
                  <UiInput
                    value={wizardAccountId}
                    onChange={(e) => setWizardAccountId(e.target.value)}
                    placeholder="wx_account_1"
                  />
                </label>
              </div>
            </div>
          )}

          {(wizardPlatform === 'slack' || wizardPlatform === 'discord') &&
            wizardMode === 'webhook' && (
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>Webhook URL</span>
                <UiInput
                  value={wizardWebhookUrl}
                  onChange={(e) => setWizardWebhookUrl(e.target.value)}
                  placeholder={
                    wizardPlatform === 'slack'
                      ? 'https://hooks.slack.com/services/...'
                      : 'https://discord.com/api/webhooks/...'
                  }
                />
              </label>
            )}

          {wizardPlatform === 'slack' && wizardMode === 'bot' && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>Bot Token (xoxb-)</span>
                <UiInput
                  type="password"
                  value={wizardBotToken}
                  onChange={(e) => setWizardBotToken(e.target.value)}
                  placeholder="xoxb-..."
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>App Token (optional)</span>
                <UiInput
                  type="password"
                  value={wizardAppToken}
                  onChange={(e) => setWizardAppToken(e.target.value)}
                  placeholder="xapp-..."
                />
              </label>
            </div>
          )}

          {wizardPlatform === 'telegram' && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>Bot Token</span>
                <UiInput
                  type="password"
                  value={wizardBotToken}
                  onChange={(e) => setWizardBotToken(e.target.value)}
                  placeholder="123456:ABC-DEF..."
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>
                  {tr('Custom API Base (optional)', '自定义代理 API（可选）', '커스텀 API Base (선택)')}
                </span>
                <UiInput
                  value={wizardApiBase}
                  onChange={(e) => setWizardApiBase(e.target.value)}
                  placeholder="https://api.telegram.org"
                />
              </label>
            </div>
          )}

          {wizardPlatform === 'discord' && wizardMode === 'bot' && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>Bot Token</span>
                <UiInput
                  type="password"
                  value={wizardBotToken}
                  onChange={(e) => setWizardBotToken(e.target.value)}
                  placeholder="discord bot token"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span style={{ color: 'var(--mo-fg-secondary)' }}>Guild ID (optional)</span>
                <UiInput
                  value={wizardGuildId}
                  onChange={(e) => setWizardGuildId(e.target.value)}
                  placeholder="guild id"
                />
              </label>
            </div>
          )}

          {wizardPlatform === 'imessage' && (
            <div
              className="rounded-xl border p-3 text-xs"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {wizardMode === 'imessage_live'
                ? tr(
                    'Delivers directly through macOS Messages.app via AppleScript using the recipient phone number or Apple ID above.',
                    '通过本机 macOS 信息 App (Messages.app) AppleScript 直发，请确保系统「辅助功能/自动化」授权并填入对方手机号或 Apple ID。',
                    '위의 전화번호 또는 Apple ID로 macOS 메시지 앱 AppleScript를 통해 직접 전송합니다.',
                  )
                : tr(
                    'Runs in sandbox simulation without invoking macOS Messages.app.',
                    '以沙盒模拟模式运行，仅持久化聊天记录而不触发真实短信/iMessage 发送。',
                    '실제 메시지 전송 없이 샌드박스 시뮬레이션으로 동작합니다.',
                  )}
            </div>
          )}

          {/* Optional Routing Overrides in Modal */}
          <div
            className="grid gap-2.5 rounded-xl border p-3 sm:grid-cols-2"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <label className="block space-y-1 text-xs">
              <span className="flex items-center gap-1" style={{ color: 'var(--mo-fg-secondary)' }}>
                {tr('Route to Companion', '绑定处理伙伴', '연결 동반자')}
              </span>
              <UiSelect
                variant="field"
                value={wizardBotId}
                onChange={setWizardBotId}
                options={botSelectOptions}
                ariaLabel={tr('Route to Companion', '绑定处理伙伴', '연결 동반자')}
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="flex items-center gap-1" style={{ color: 'var(--mo-fg-secondary)' }}>
                <FolderGit2 className="h-3 w-3" />
                {tr('Working Directory', '绑定工作区路径', '작업 폴더')}
              </span>
              <UiInput
                value={wizardWorkingDir}
                onChange={(e) => setWizardWorkingDir(e.target.value)}
                placeholder="/path/to/workspace"
              />
            </label>
            <div className="space-y-1 text-xs sm:col-span-2">
              <span className="block" style={{ color: 'var(--mo-fg-secondary)' }}>
                {tr('Group Policy', '群聊回复策略', '그룹 정책')}
              </span>
              <UiSegmentedControl<GroupPolicy>
                value={wizardGroupPolicy}
                onChange={setWizardGroupPolicy}
                options={[
                  { id: 'mention_only', label: tr('@Mention Only', '仅 @ 触发', '@멘션만') },
                  { id: 'always', label: tr('All Messages', '全部响应', '모든 메시지') },
                  { id: 'dm_only', label: tr('Direct Only', '仅私聊', '1:1만') },
                ]}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <UiButton
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setWizardOpen(false)}
            >
              {tr('Cancel', '取消', '취소')}
            </UiButton>
            <UiButton
              type="submit"
              variant="primary"
              size="md"
              disabled={wizardSaving || (!wizardTargetId && !wizardChannel.trim())}
            >
              {wizardSaving
                ? tr('Saving...', '保存中...', '저장 중...')
                : wizardTargetId
                  ? tr('Save Changes', '保存修改', '변경 저장')
                  : tr('Bind & Activate', '绑定并启用', '연결 및 활성화')}
            </UiButton>
          </div>
        </form>
      </UiModal>
    </div>
  );
}
