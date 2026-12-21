import { normalizePlatformId } from './imCatalog';

export interface ImPlatformBrandMeta {
  id: 'feishu' | 'dingtalk' | 'wecom' | 'wechat' | 'slack' | 'telegram' | 'discord' | 'imessage';
  accent: string;
  tintBg: string;
  shortLabel: string;
}

export const IM_PLATFORM_BRAND_META: Record<ImPlatformBrandMeta['id'], ImPlatformBrandMeta> = {
  feishu: {
    id: 'feishu',
    accent: '#3370FF',
    tintBg: 'rgba(51, 112, 255, 0.10)',
    shortLabel: '飞书',
  },
  dingtalk: {
    id: 'dingtalk',
    accent: '#0089FF',
    tintBg: 'rgba(0, 137, 255, 0.10)',
    shortLabel: '钉钉',
  },
  wecom: {
    id: 'wecom',
    accent: '#267EF0',
    tintBg: 'rgba(38, 126, 240, 0.10)',
    shortLabel: '企微',
  },
  wechat: {
    id: 'wechat',
    accent: '#07C160',
    tintBg: 'rgba(7, 193, 96, 0.11)',
    shortLabel: '微信',
  },
  slack: {
    id: 'slack',
    accent: '#4A154B',
    tintBg: 'rgba(74, 21, 75, 0.08)',
    shortLabel: 'Slack',
  },
  telegram: {
    id: 'telegram',
    accent: '#26A5E4',
    tintBg: 'rgba(38, 165, 228, 0.11)',
    shortLabel: 'Telegram',
  },
  discord: {
    id: 'discord',
    accent: '#5865F2',
    tintBg: 'rgba(88, 101, 242, 0.11)',
    shortLabel: 'Discord',
  },
  imessage: {
    id: 'imessage',
    accent: '#34C759',
    tintBg: 'rgba(52, 199, 89, 0.12)',
    shortLabel: 'iMessage',
  },
};

export function getPlatformBrandMeta(platform: string): ImPlatformBrandMeta {
  const norm = normalizePlatformId(platform) as ImPlatformBrandMeta['id'];
  return IM_PLATFORM_BRAND_META[norm] ?? IM_PLATFORM_BRAND_META.feishu;
}

function renderBrandSvg(id: ImPlatformBrandMeta['id'], iconPx: number) {
  switch (id) {
    case 'feishu':
      return (
        <svg width={iconPx} height={iconPx} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M4.2 6.8L11.6 10.6C12.7 11.2 13.6 12.1 14.1 13.3L16 17.6C10.9 17.2 6.7 14 4.8 9.2L4.2 6.8Z"
            fill="#00D6B9"
          />
          <path
            d="M19.8 6.4L12.1 10.9C10.2 12 9 14 8.9 16.2L8.8 18.8C13.7 18.6 17.9 15.1 19.3 10.2L19.8 6.4Z"
            fill="#3370FF"
          />
          <path
            d="M5.6 5.2C8.3 6.2 10.8 7.8 12.9 9.8L10.3 11.7C8.2 10.1 6.4 8.3 5.1 6.2L5.6 5.2Z"
            fill="#1456F0"
          />
        </svg>
      );
    case 'dingtalk':
      return (
        <svg width={iconPx} height={iconPx} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M5.1 6.1C5.4 5.5 6.1 5.3 6.7 5.6C9.5 7 13.7 8.8 18.2 9.4C18.9 9.5 19.2 10.3 18.7 10.9C17.4 12.4 15.3 13.6 13.4 14.2L15.7 14.5C16.2 14.6 16.4 15.2 16 15.6L11.2 20.1C10.7 20.5 9.9 20 10.2 19.4L11.6 16.2L9.2 16C8.6 15.9 8.3 15.2 8.7 14.7L10.5 12.4C8.4 11.5 6.4 10.1 5.2 8.1C4.8 7.5 4.8 6.7 5.1 6.1Z"
            fill="#0089FF"
          />
        </svg>
      );
    case 'wecom':
      return (
        <svg width={iconPx} height={iconPx} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 4.2C7.4 4.2 3.8 7.3 3.8 11.1C3.8 13.2 4.9 15.1 6.7 16.4L5.9 19.2L9.1 17.6C10 17.9 11 18 12 18C16.6 18 20.2 14.9 20.2 11.1C20.2 7.3 16.6 4.2 12 4.2Z"
            fill="#267EF0"
          />
          <circle cx="9.2" cy="11.1" r="1.45" fill="#FFFFFF" />
          <circle cx="14.8" cy="11.1" r="1.45" fill="#07C160" />
          <path
            d="M16.5 15.6C18.3 14.6 19.5 13 19.5 11.1C19.5 10.2 19.2 9.4 18.8 8.7"
            stroke="#59B7FF"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <circle cx="12" cy="11.1" r="1.15" fill="#FFB800" />
        </svg>
      );
    case 'wechat':
      return (
        <svg width={iconPx} height={iconPx} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M9.6 5.2C5.9 5.2 3 7.7 3 10.8C3 12.6 4 14.2 5.6 15.2L5 17.4L7.4 16.2C8.1 16.4 8.8 16.5 9.6 16.5C13.3 16.5 16.2 14 16.2 10.8C16.2 7.7 13.3 5.2 9.6 5.2Z"
            fill="#07C160"
          />
          <circle cx="7.4" cy="9.7" r="0.95" fill="#FFFFFF" />
          <circle cx="11.6" cy="9.7" r="0.95" fill="#FFFFFF" />
          <path
            d="M15.4 10.6C12.4 10.6 10 12.7 10 15.2C10 17.7 12.4 19.7 15.4 19.7C16.1 19.7 16.8 19.6 17.4 19.4L19.4 20.4L18.9 18.5C20.2 17.7 21 16.5 21 15.2C21 12.7 18.5 10.6 15.4 10.6Z"
            fill="#10B981"
            stroke="#FFFFFF"
            strokeWidth="0.9"
          />
          <circle cx="13.7" cy="14.5" r="0.85" fill="#FFFFFF" />
          <circle cx="17.1" cy="14.5" r="0.85" fill="#FFFFFF" />
        </svg>
      );
    case 'slack':
      return (
        <svg width={iconPx} height={iconPx} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M6.4 14.3a1.7 1.7 0 1 1-1.7-1.7h1.7v1.7zm.85 0a1.7 1.7 0 1 1 3.4 0v4.2a1.7 1.7 0 1 1-3.4 0v-4.2z"
            fill="#E01E5A"
          />
          <path
            d="M9.7 6.4a1.7 1.7 0 1 1 1.7-1.7v1.7H9.7zm0 .85a1.7 1.7 0 1 1 0 3.4H5.5a1.7 1.7 0 1 1 0-3.4h4.2z"
            fill="#36C5F0"
          />
          <path
            d="M17.6 9.7a1.7 1.7 0 1 1 1.7 1.7h-1.7V9.7zm-.85 0a1.7 1.7 0 1 1-3.4 0V5.5a1.7 1.7 0 1 1 3.4 0v4.2z"
            fill="#2EB67D"
          />
          <path
            d="M14.3 17.6a1.7 1.7 0 1 1-1.7 1.7v-1.7h1.7zm0-.85a1.7 1.7 0 1 1 0-3.4h4.2a1.7 1.7 0 1 1 0 3.4h-4.2z"
            fill="#ECB22E"
          />
        </svg>
      );
    case 'telegram':
      return (
        <svg width={iconPx} height={iconPx} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.6" fill="#26A5E4" />
          <path
            d="M16.9 7.8L15.1 16.3C14.9 17 14.5 17.2 13.9 16.9L10.7 14.5L9.2 16C9 16.2 8.8 16.3 8.5 16.3L8.7 13.1L14.6 7.8C14.8 7.6 14.5 7.5 14.2 7.7L6.9 12.3L3.8 11.3C3.1 11.1 3.1 10.6 3.9 10.3L16 5.7C16.6 5.5 17.1 5.9 16.9 7.8Z"
            fill="#FFFFFF"
            transform="translate(1 0.8) scale(0.92)"
          />
        </svg>
      );
    case 'discord':
      return (
        <svg width={iconPx} height={iconPx} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M18.6 6.7A15.8 15.8 0 0 0 14.7 5.5l-.2.4a14.4 14.4 0 0 1 3.5 1.3 12.2 12.2 0 0 0-11.9 0A14.4 14.4 0 0 1 9.6 5.9l-.2-.4a15.8 15.8 0 0 0-3.9 1.2C3 10.3 2.3 13.8 2.6 17.3a15.9 15.9 0 0 0 4.8 2.4c.4-.5.7-1.1 1-1.7-.6-.2-1.1-.5-1.6-.8l.4-.3a11.3 11.3 0 0 0 9.6 0l.4.3c-.5.3-1 .6-1.6.8.3.6.6 1.2 1 1.7a15.9 15.9 0 0 0 4.8-2.4c.4-4-.7-7.5-2.8-10.6ZM8.9 15.1c-.9 0-1.7-.8-1.7-1.9 0-1 .7-1.9 1.7-1.9s1.7.9 1.7 1.9c0 1-.8 1.9-1.7 1.9Zm6.2 0c-.9 0-1.7-.8-1.7-1.9 0-1 .7-1.9 1.7-1.9s1.7.9 1.7 1.9c0 1-.7 1.9-1.7 1.9Z"
            fill="#5865F2"
          />
        </svg>
      );
    case 'imessage':
      return (
        <svg width={iconPx} height={iconPx} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2.6" y="2.6" width="18.8" height="18.8" rx="4.8" fill="#34C759" />
          <path
            d="M12 6.8C8.6 6.8 5.9 9 5.9 11.7C5.9 13.2 6.7 14.5 8 15.4C7.9 16.2 7.5 17 6.9 17.5C8.1 17.4 9.3 16.9 10.1 16.3C10.7 16.5 11.3 16.6 12 16.6C15.4 16.6 18.1 14.4 18.1 11.7C18.1 9 15.4 6.8 12 6.8Z"
            fill="#FFFFFF"
          />
        </svg>
      );
  }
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
  const iconPx = size === 'sm' ? 16 : size === 'lg' ? 24 : 22;

  return (
    <span
      data-testid={`im-platform-logo-${brand.id}`}
      className={`inline-flex shrink-0 items-center justify-center select-none ${boxClass} ${className}`}
      style={{ backgroundColor: brand.tintBg }}
      aria-hidden="true"
    >
      {renderBrandSvg(brand.id, iconPx)}
    </span>
  );
}
