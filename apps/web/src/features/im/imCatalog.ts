export interface PlatformDescriptor {
  platform: string;
  maxMessageChars: number;
  adapterRegistered: boolean;
}

export interface ImBindingView {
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

export interface ImMessage {
  id: string;
  bindingId: string;
  direction: string;
  externalMessageId: string;
  senderId: string;
  contentText: string;
  status: string;
  createdAt: number;
}

export interface ConnectionTestResult {
  ok: boolean;
  mode: string;
  detail: string;
}

export interface ImDefaultsConfig {
  defaultBotId: string | null;
  defaultWorkingDir: string | null;
  groupPolicy: string;
  autoChunk: boolean;
}

export interface BotOptionDto {
  id: string;
  name: string;
  defaultHarness?: string;
}

export type PlatformGroup = 'china' | 'global' | 'local';
export type GroupPolicy = 'mention_only' | 'always' | 'dm_only';
export type WizardAuthMode = 'webhook' | 'openapi' | 'corp' | 'bot' | 'ilink' | 'imessage_live' | 'imessage_sim';

export interface PlatformCatalogEntry {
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

export const PLATFORM_CATALOG: PlatformCatalogEntry[] = [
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

export const DEFAULT_IM_CONFIG: ImDefaultsConfig = {
  defaultBotId: null,
  defaultWorkingDir: null,
  groupPolicy: 'mention_only',
  autoChunk: true,
};

const IM_DEFAULTS_LS_KEY = 'mateone.im.defaults.v1';

export function normalizePlatformId(platform: string): string {
  const clean = platform.trim().toLowerCase();
  return clean === 'ilink' ? 'wechat' : clean;
}

export function getCatalogEntry(platform: string): PlatformCatalogEntry {
  const norm = normalizePlatformId(platform);
  return PLATFORM_CATALOG.find((p) => p.id === norm) ?? PLATFORM_CATALOG[0];
}

export function readCachedDefaults(): ImDefaultsConfig {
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

export function writeCachedDefaults(cfg: ImDefaultsConfig): void {
  try {
    localStorage.setItem(IM_DEFAULTS_LS_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}
