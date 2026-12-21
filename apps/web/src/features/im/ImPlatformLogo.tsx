import { normalizePlatformId } from './imCatalog';

export interface ImPlatformBrandMeta {
  id: 'feishu' | 'dingtalk' | 'wecom' | 'wechat' | 'slack' | 'telegram' | 'discord' | 'imessage';
  accent: string;
  tintBg: string;
  shortLabel: string;
  iconSrc: string;
  sizePx: { sm: number; md: number; lg: number };
}

export const IM_PLATFORM_BRAND_META: Record<ImPlatformBrandMeta['id'], ImPlatformBrandMeta> = {
  feishu: {
    id: 'feishu',
    accent: '#3370FF',
    tintBg: 'rgba(51, 112, 255, 0.08)',
    shortLabel: '飞书',
    iconSrc: '/icons/im/feishu.svg',
    sizePx: { sm: 16, md: 24, lg: 26 },
  },
  dingtalk: {
    id: 'dingtalk',
    accent: '#0089FF',
    tintBg: 'rgba(0, 137, 255, 0.08)',
    shortLabel: '钉钉',
    iconSrc: '/icons/im/dingtalk.svg',
    sizePx: { sm: 17, md: 26, lg: 28 },
  },
  wecom: {
    id: 'wecom',
    accent: '#267EF0',
    tintBg: 'rgba(38, 126, 240, 0.08)',
    shortLabel: '企微',
    iconSrc: '/icons/im/wecom.svg',
    sizePx: { sm: 17, md: 26, lg: 28 },
  },
  wechat: {
    id: 'wechat',
    accent: '#07C160',
    tintBg: 'rgba(7, 193, 96, 0.10)',
    shortLabel: '微信',
    iconSrc: '/icons/im/wechat.svg',
    sizePx: { sm: 17, md: 25, lg: 27 },
  },
  slack: {
    id: 'slack',
    accent: '#4A154B',
    tintBg: 'rgba(74, 21, 75, 0.06)',
    shortLabel: 'Slack',
    iconSrc: '/icons/im/slack.svg',
    sizePx: { sm: 15, md: 22, lg: 24 },
  },
  telegram: {
    id: 'telegram',
    accent: '#26A5E4',
    tintBg: 'rgba(38, 165, 228, 0.10)',
    shortLabel: 'Telegram',
    iconSrc: '/icons/im/telegram.svg',
    sizePx: { sm: 16, md: 24, lg: 26 },
  },
  discord: {
    id: 'discord',
    accent: '#5865F2',
    tintBg: 'rgba(88, 101, 242, 0.10)',
    shortLabel: 'Discord',
    iconSrc: '/icons/im/discord.svg',
    sizePx: { sm: 16, md: 24, lg: 26 },
  },
  imessage: {
    id: 'imessage',
    accent: '#34C759',
    tintBg: 'rgba(52, 199, 89, 0.10)',
    shortLabel: 'iMessage',
    iconSrc: '/icons/im/imessage.png',
    sizePx: { sm: 18, md: 28, lg: 30 },
  },
};

export function getPlatformBrandMeta(platform: string): ImPlatformBrandMeta {
  const norm = normalizePlatformId(platform) as ImPlatformBrandMeta['id'];
  return IM_PLATFORM_BRAND_META[norm] ?? IM_PLATFORM_BRAND_META.feishu;
}

export function ImPlatformLogo({
  platform,
  size = 'md',
  className = '',
}: {
  platform: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const brand = getPlatformBrandMeta(platform);
  const boxClass =
    size === 'sm'
      ? 'h-7 w-7 rounded-lg border'
      : size === 'lg'
        ? 'h-11 w-11 rounded-xl border'
        : 'h-10 w-10 rounded-xl border';
  const px = brand.sizePx[size];

  return (
    <span
      data-testid={`im-platform-logo-${brand.id}`}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden select-none ${boxClass} ${className}`}
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
      aria-hidden="true"
    >
      <img
        src={brand.iconSrc}
        alt=""
        width={px}
        height={px}
        draggable={false}
        className="object-contain"
        style={{ width: px, height: px }}
      />
    </span>
  );
}
