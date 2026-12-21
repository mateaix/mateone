import { normalizePlatformId } from './imCatalog';

export interface ImPlatformBrandMeta {
  id: 'feishu' | 'dingtalk' | 'wecom' | 'wechat' | 'slack' | 'telegram' | 'discord' | 'imessage';
  accent: string;
  tintBg: string;
  shortLabel: string;
  iconSrc: string;
  fullBleed?: boolean;
}

export const IM_PLATFORM_BRAND_META: Record<ImPlatformBrandMeta['id'], ImPlatformBrandMeta> = {
  feishu: {
    id: 'feishu',
    accent: '#3370FF',
    tintBg: 'rgba(51, 112, 255, 0.08)',
    shortLabel: '飞书',
    iconSrc: '/icons/im/feishu.svg',
  },
  dingtalk: {
    id: 'dingtalk',
    accent: '#0089FF',
    tintBg: 'transparent',
    shortLabel: '钉钉',
    iconSrc: '/icons/im/dingtalk.svg',
    fullBleed: true,
  },
  wecom: {
    id: 'wecom',
    accent: '#267EF0',
    tintBg: 'rgba(38, 126, 240, 0.08)',
    shortLabel: '企微',
    iconSrc: '/icons/im/wecom.svg',
  },
  wechat: {
    id: 'wechat',
    accent: '#07C160',
    tintBg: 'rgba(7, 193, 96, 0.10)',
    shortLabel: '微信',
    iconSrc: '/icons/im/wechat.svg',
  },
  slack: {
    id: 'slack',
    accent: '#4A154B',
    tintBg: 'rgba(74, 21, 75, 0.06)',
    shortLabel: 'Slack',
    iconSrc: '/icons/im/slack.svg',
  },
  telegram: {
    id: 'telegram',
    accent: '#26A5E4',
    tintBg: 'transparent',
    shortLabel: 'Telegram',
    iconSrc: '/icons/im/telegram.svg',
    fullBleed: true,
  },
  discord: {
    id: 'discord',
    accent: '#5865F2',
    tintBg: 'rgba(88, 101, 242, 0.10)',
    shortLabel: 'Discord',
    iconSrc: '/icons/im/discord.svg',
  },
  imessage: {
    id: 'imessage',
    accent: '#34C759',
    tintBg: 'transparent',
    shortLabel: 'iMessage',
    iconSrc: '/icons/im/imessage.png',
    fullBleed: true,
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
      ? 'h-6 w-6 rounded-lg'
      : size === 'lg'
        ? 'h-10 w-10 rounded-xl'
        : 'h-9 w-9 rounded-xl';
  const imgClass = brand.fullBleed
    ? 'h-full w-full object-contain'
    : size === 'sm'
      ? 'h-4 w-4 object-contain'
      : size === 'lg'
        ? 'h-6 w-6 object-contain'
        : 'h-5 w-5 object-contain';

  return (
    <span
      data-testid={`im-platform-logo-${brand.id}`}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden select-none ${boxClass} ${
        brand.fullBleed ? '' : 'border'
      } ${className}`}
      style={
        brand.fullBleed
          ? undefined
          : {
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }
      }
      aria-hidden="true"
    >
      <img
        src={brand.iconSrc}
        alt=""
        draggable={false}
        className={imgClass}
      />
    </span>
  );
}
