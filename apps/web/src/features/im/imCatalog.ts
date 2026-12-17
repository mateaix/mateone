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
  attachmentsJson?: string | null;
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
  channelPlaceholder: string;
  defaultMode: WizardAuthMode;
  modes: WizardAuthMode[];
}

export const PLATFORM_CATALOG: PlatformCatalogEntry[] = [
  {
    id: 'feishu',
    group: 'china',
    maxChars: 4000,
    channelPlaceholder: 'oc_group_12345 / dev-ops',
    defaultMode: 'webhook',
    modes: ['webhook', 'openapi'],
  },
  {
    id: 'dingtalk',
    group: 'china',
    maxChars: 4000,
    channelPlaceholder: 'duty-alerts / cid_xxx',
    defaultMode: 'webhook',
    modes: ['webhook', 'corp'],
  },
  {
    id: 'wecom',
    group: 'china',
    maxChars: 4000,
    channelPlaceholder: 'eng-ops / @all',
    defaultMode: 'webhook',
    modes: ['webhook', 'corp'],
  },
  {
    id: 'wechat',
    group: 'china',
    maxChars: 4000,
    channelPlaceholder: 'wxid_channel / direct-contact',
    defaultMode: 'ilink',
    modes: ['ilink'],
  },
  {
    id: 'slack',
    group: 'global',
    maxChars: 4000,
    channelPlaceholder: '#eng-ops / C01234567',
    defaultMode: 'webhook',
    modes: ['webhook', 'bot'],
  },
  {
    id: 'telegram',
    group: 'global',
    maxChars: 4096,
    channelPlaceholder: '@ops_channel or -1001234567890',
    defaultMode: 'bot',
    modes: ['bot'],
  },
  {
    id: 'discord',
    group: 'global',
    maxChars: 2000,
    channelPlaceholder: '123456789012345678 / #dev',
    defaultMode: 'webhook',
    modes: ['webhook', 'bot'],
  },
  {
    id: 'imessage',
    group: 'local',
    maxChars: 4000,
    channelPlaceholder: '+15550102030 or apple@icloud.com',
    defaultMode: 'imessage_live',
    modes: ['imessage_live', 'imessage_sim'],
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
