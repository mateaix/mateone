import { useId } from 'react';
import type { AppIconKey } from './appsCatalog';
import './appIconBadge.css';

export interface AppIconTheme {
  highlight: string;
  light: string;
  mid: string;
  deep: string;
  dark: string;
  glow: string;
  accent: string;
}

export const APP_ICON_THEMES: Record<AppIconKey, AppIconTheme> = {
  clapperboard: {
    highlight: '#fff1f5',
    light: '#fb7185',
    mid: '#e11d48',
    deep: '#881337',
    dark: '#4c0519',
    glow: 'rgba(225, 29, 72, 0.28)',
    accent: '#e11d48',
  },
  compass: {
    highlight: '#eff6ff',
    light: '#60a5fa',
    mid: '#2563eb',
    deep: '#1d4ed8',
    dark: '#172554',
    glow: 'rgba(37, 99, 235, 0.28)',
    accent: '#2563eb',
  },
  kanban: {
    highlight: '#fffbeb',
    light: '#fbbf24',
    mid: '#ea580c',
    deep: '#b45309',
    dark: '#451a03',
    glow: 'rgba(234, 88, 12, 0.28)',
    accent: '#d97706',
  },
  code: {
    highlight: '#ecfdf5',
    light: '#34d399',
    mid: '#059669',
    deep: '#047857',
    dark: '#022c22',
    glow: 'rgba(5, 150, 105, 0.28)',
    accent: '#059669',
  },
  shield: {
    highlight: '#f5f3ff',
    light: '#a78bfa',
    mid: '#7c3aed',
    deep: '#5b21b6',
    dark: '#2e1065',
    glow: 'rgba(124, 58, 237, 0.28)',
    accent: '#7c3aed',
  },
  trending: {
    highlight: '#fff7ed',
    light: '#fb923c',
    mid: '#f97316',
    deep: '#c2410c',
    dark: '#431407',
    glow: 'rgba(249, 115, 22, 0.28)',
    accent: '#ea580c',
  },
  calculator: {
    highlight: '#f0fdfa',
    light: '#2dd4bf',
    mid: '#0d9488',
    deep: '#0f766e',
    dark: '#042f2e',
    glow: 'rgba(13, 148, 136, 0.28)',
    accent: '#0d9488',
  },
  fileText: {
    highlight: '#eef2ff',
    light: '#818cf8',
    mid: '#4f46e5',
    deep: '#3730a3',
    dark: '#1e1b4b',
    glow: 'rgba(79, 70, 229, 0.28)',
    accent: '#4f46e5',
  },
  table: {
    highlight: '#f0fdf4',
    light: '#4ade80',
    mid: '#16a34a',
    deep: '#15803d',
    dark: '#052e16',
    glow: 'rgba(22, 163, 74, 0.28)',
    accent: '#16a34a',
  },
  presentation: {
    highlight: '#fdf4ff',
    light: '#e879f9',
    mid: '#c026d3',
    deep: '#86198f',
    dark: '#4a044e',
    glow: 'rgba(192, 38, 211, 0.28)',
    accent: '#c026d3',
  },
};

export function getAppIconTheme(icon: AppIconKey): AppIconTheme {
  return APP_ICON_THEMES[icon] ?? APP_ICON_THEMES.compass;
}

const SQUIRCLE = 'M27 8H73Q90 8 90 25V69Q90 86 73 86H27Q10 86 10 69V25Q10 8 27 8Z';
const COMPASS_DISC = 'M50 7a40 40 0 1 1 0 80 40 40 0 1 1 0-80';
const SHIELD_BODY = 'M50 5Q67 15 88 18V43Q88 73 50 90Q12 73 12 43V18Q33 15 50 5Z';
const DOC_BODY = 'M24 8H61L84 31V70Q84 86 68 86H28Q12 86 12 70V24Q12 8 24 8Z';
const STAGE_SCREEN = 'M19 10H81Q92 10 92 21V59Q92 70 81 70H19Q8 70 8 59V21Q8 10 19 10Z';

function getBodyPath(icon: AppIconKey): string {
  switch (icon) {
    case 'compass':
      return COMPASS_DISC;
    case 'shield':
      return SHIELD_BODY;
    case 'fileText':
      return DOC_BODY;
    case 'presentation':
      return STAGE_SCREEN;
    default:
      return SQUIRCLE;
  }
}

function renderGlyph(icon: AppIconKey, theme: AppIconTheme, fill: string) {
  switch (icon) {
    case 'clapperboard':
      return (
        <g>
          <path d="M12 29H88V36H12Z" fill={fill} opacity="0.28" />
          <path d="M22 8L34 8L24 29H12ZM46 8L58 8L48 29H36ZM70 8L82 8L72 29H60Z" fill={fill} opacity="0.42" />
          <path
            d="M41 44Q41 40 45 42L66 54Q70 56 66 59L45 71Q41 73 41 69Z"
            fill={fill}
          />
        </g>
      );
    case 'compass':
      return (
        <g>
          <circle cx="50" cy="47" r="29" fill="none" stroke={fill} strokeWidth="2.5" opacity="0.32" />
          <path d="M50 11V17M50 77V83M14 47H20M80 47H86" stroke={fill} strokeWidth="3.5" strokeLinecap="round" opacity="0.65" />
          <g className="mo-app-needle">
            <path d="M50 19L61 47H39Z" fill={fill} />
            <path d="M50 75L61 47H39Z" fill={theme.dark} opacity="0.68" />
            <circle cx="50" cy="47" r="5" fill={theme.highlight} stroke={theme.dark} strokeWidth="2" />
          </g>
        </g>
      );
    case 'kanban':
      return (
        <g fill={fill}>
          <rect x="21" y="25" width="16" height="44" rx="5" opacity="0.96" />
          <rect x="42" y="25" width="16" height="31" rx="5" opacity="0.88" />
          <rect x="63" y="25" width="16" height="22" rx="5" opacity="0.72" />
          <circle cx="71" cy="61" r="8" fill={theme.highlight} opacity="0.95" />
          <path
            d="M67.5 61L70 63.5L74.8 58.5"
            fill="none"
            stroke={theme.deep}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    case 'code':
      return (
        <g
          fill="none"
          stroke={fill}
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M35 33L21 47L35 61" />
          <path d="M65 33L79 47L65 61" />
          <path d="M55 27L45 67" strokeWidth="6.5" opacity="0.88" />
        </g>
      );
    case 'shield':
      return (
        <path
          d="M32 48L44 60L69 34"
          fill="none"
          stroke={fill}
          strokeWidth="9.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'trending':
      return (
        <g>
          <path d="M22 68H78" stroke={fill} strokeWidth="3.5" strokeLinecap="round" opacity="0.32" />
          <path
            d="M23 62L41 44L53 54L75 29"
            fill="none"
            stroke={fill}
            strokeWidth="8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M61 28H77V44"
            fill="none"
            stroke={fill}
            strokeWidth="7.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="41" cy="44" r="4" fill={theme.highlight} />
        </g>
      );
    case 'calculator':
      return (
        <g fill={fill}>
          <rect x="23" y="21" width="54" height="12" rx="5" opacity="0.88" />
          <rect x="24" y="54" width="13" height="20" rx="4" opacity="0.72" />
          <rect x="43.5" y="45" width="13" height="29" rx="4" opacity="0.86" />
          <rect x="63" y="38" width="13" height="36" rx="4" />
        </g>
      );
    case 'fileText':
      return (
        <g>
          <path d="M61 8V25Q61 31 67 31H84Z" fill={theme.dark} opacity="0.36" />
          <path d="M61 8L84 31H67Q61 31 61 25Z" fill={theme.highlight} opacity="0.85" />
          <rect x="24" y="36" width="32" height="7" rx="3.5" fill={fill} />
          <rect x="24" y="51" width="46" height="6" rx="3" fill={fill} opacity="0.88" />
          <rect x="24" y="64" width="38" height="6" rx="3" fill={fill} opacity="0.76" />
        </g>
      );
    case 'table':
      return (
        <g>
          <rect x="21" y="22" width="58" height="13" rx="4" fill={fill} opacity="0.96" />
          <rect x="21" y="40" width="26" height="13" rx="3.5" fill={fill} opacity="0.78" />
          <rect x="52" y="40" width="27" height="13" rx="3.5" fill={fill} opacity="0.62" />
          <rect x="21" y="58" width="26" height="13" rx="3.5" fill={fill} opacity="0.62" />
          <rect x="52" y="58" width="27" height="13" rx="3.5" fill={fill} opacity="0.85" />
        </g>
      );
    case 'presentation':
      return (
        <g fill={fill}>
          <rect x="21" y="22" width="32" height="7" rx="3.5" opacity="0.95" />
          <rect x="21" y="34" width="22" height="5" rx="2.5" opacity="0.72" />
          <rect x="21" y="43" width="16" height="5" rx="2.5" opacity="0.56" />
          <rect x="56" y="42" width="8" height="16" rx="2.5" opacity="0.78" />
          <rect x="68" y="33" width="8" height="25" rx="2.5" opacity="0.96" />
        </g>
      );
  }
}

export function AppIconBadge({
  icon,
  size = 'md',
  live = false,
}: {
  icon: AppIconKey;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  live?: boolean;
}) {
  const uid = useId();
  const theme = getAppIconTheme(icon);
  const body = getBodyPath(icon);
  const faceId = `${uid}-face`;
  const edgeId = `${uid}-edge`;
  const sheenId = `${uid}-sheen`;

  const sizeCls =
    size === 'xs'
      ? 'h-[18px] w-[18px]'
      : size === 'sm'
        ? 'h-[30px] w-[30px]'
        : size === 'lg'
          ? 'h-[58px] w-[58px]'
          : 'h-[46px] w-[46px]';

  return (
    <span
      className={`mo-app-emblem ${sizeCls}`}
      data-live={live}
      data-size={size}
      data-app-icon={icon}
      style={{ '--mo-app-glow': theme.glow } as React.CSSProperties}
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100" width="100%" height="100%">
        <defs>
          <linearGradient id={faceId} x1="12%" y1="0%" x2="88%" y2="100%">
            <stop offset="0%" stopColor={theme.highlight} stopOpacity="0.95" />
            <stop offset="22%" stopColor={theme.light} />
            <stop offset="68%" stopColor={theme.mid} />
            <stop offset="100%" stopColor={theme.deep} />
          </linearGradient>
          <linearGradient id={edgeId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={theme.mid} />
            <stop offset="30%" stopColor={theme.dark} />
            <stop offset="78%" stopColor={theme.dark} />
            <stop offset="100%" stopColor={theme.deep} />
          </linearGradient>
          <linearGradient id={sheenId} x1="50%" y1="0%" x2="50%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.46" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>

        {icon === 'presentation' && (
          <g fill={`url(#${edgeId})`}>
            <path d="M46 70H54V82H46Z" />
            <path d="M31 82Q50 78 69 82Q71 86 68 89Q50 85 32 89Q29 86 31 82Z" />
          </g>
        )}

        {/* Extruded 3D side bezel matching CompanionAvatar */}
        <path
          d={body}
          transform="translate(0 5.5)"
          fill={`url(#${edgeId})`}
          stroke={theme.dark}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {/* Glossy sculpted face */}
        <path
          d={body}
          fill={`url(#${faceId})`}
          stroke={theme.highlight}
          strokeOpacity="0.65"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Soft top specular highlight */}
        <path
          d={body}
          fill={`url(#${sheenId})`}
          transform="translate(0 1.5) scale(0.92)"
          style={{ transformOrigin: '50px 16px' }}
        />
      </svg>

      {/* Elevated white embossed foreground glyph */}
      <svg viewBox="0 0 100 100" width="100%" height="100%" className="mo-app-glyph">
        <g transform="translate(0 2.5)" opacity="0.28">
          {renderGlyph(icon, theme, theme.dark)}
        </g>
        {renderGlyph(icon, theme, '#ffffff')}
      </svg>
    </span>
  );
}

export type ComboColorId =
  | 'cobalt'
  | 'violet'
  | 'emerald'
  | 'amber'
  | 'crimson'
  | 'teal'
  | 'magenta';

export const COMBO_COLOR_ORDER: readonly ComboColorId[] = [
  'cobalt',
  'violet',
  'emerald',
  'amber',
  'crimson',
  'teal',
  'magenta',
] as const;

export const COMBO_COLOR_THEMES: Record<ComboColorId, AppIconTheme> = {
  cobalt: APP_ICON_THEMES.compass,
  violet: APP_ICON_THEMES.shield,
  emerald: APP_ICON_THEMES.code,
  amber: APP_ICON_THEMES.kanban,
  crimson: APP_ICON_THEMES.clapperboard,
  teal: APP_ICON_THEMES.calculator,
  magenta: APP_ICON_THEMES.presentation,
};

export function normalizeComboColor(value?: string | null): ComboColorId {
  if (value && value in COMBO_COLOR_THEMES) {
    return value as ComboColorId;
  }
  return 'cobalt';
}

function renderGroupGlyph(fill: string) {
  return (
    <g fill={fill}>
      {/* Left flanking member */}
      <circle cx="29" cy="40" r="8.2" opacity="0.8" />
      <path d="M16 63.5C16 55.2 21.8 50.5 29 50.5C33.4 50.5 37.2 52.3 39.4 55.4L34 67H19.5Q16 67 16 63.5Z" opacity="0.78" />
      {/* Right flanking member */}
      <circle cx="71" cy="40" r="8.2" opacity="0.8" />
      <path d="M84 63.5C84 55.2 78.2 50.5 71 50.5C66.6 50.5 62.8 52.3 60.6 55.4L66 67H80.5Q84 67 84 63.5Z" opacity="0.78" />
      {/* Center lead member */}
      <circle cx="50" cy="34" r="10.8" />
      <path d="M31.5 65.5C31.5 54.6 39.5 47.5 50 47.5C60.5 47.5 68.5 54.6 68.5 65.5Q68.5 70 64 70H36Q31.5 70 31.5 65.5Z" />
    </g>
  );
}

export function ComboGroupBadge({
  color = 'cobalt',
  size = 'md',
  live = false,
}: {
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  live?: boolean;
}) {
  const uid = useId();
  const colorId = normalizeComboColor(color);
  const theme = COMBO_COLOR_THEMES[colorId];
  const faceId = `${uid}-cface`;
  const edgeId = `${uid}-cedge`;
  const sheenId = `${uid}-csheen`;

  const sizeCls =
    size === 'xs'
      ? 'h-[18px] w-[18px]'
      : size === 'sm'
        ? 'h-[30px] w-[30px]'
        : size === 'lg'
          ? 'h-[58px] w-[58px]'
          : 'h-[40px] w-[40px]';

  return (
    <span
      className={`mo-app-emblem ${sizeCls}`}
      data-live={live}
      data-size={size}
      data-combo-color={colorId}
      style={{ '--mo-app-glow': theme.glow } as React.CSSProperties}
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100" width="100%" height="100%">
        <defs>
          <linearGradient id={faceId} x1="12%" y1="0%" x2="88%" y2="100%">
            <stop offset="0%" stopColor={theme.highlight} stopOpacity="0.95" />
            <stop offset="22%" stopColor={theme.light} />
            <stop offset="68%" stopColor={theme.mid} />
            <stop offset="100%" stopColor={theme.deep} />
          </linearGradient>
          <linearGradient id={edgeId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={theme.mid} />
            <stop offset="30%" stopColor={theme.dark} />
            <stop offset="78%" stopColor={theme.dark} />
            <stop offset="100%" stopColor={theme.deep} />
          </linearGradient>
          <linearGradient id={sheenId} x1="50%" y1="0%" x2="50%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.46" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>

        <path
          d={SQUIRCLE}
          transform="translate(0 5.5)"
          fill={`url(#${edgeId})`}
          stroke={theme.dark}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path
          d={SQUIRCLE}
          fill={`url(#${faceId})`}
          stroke={theme.highlight}
          strokeOpacity="0.65"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d={SQUIRCLE}
          fill={`url(#${sheenId})`}
          transform="translate(0 1.5) scale(0.92)"
          style={{ transformOrigin: '50px 16px' }}
        />
      </svg>

      <svg viewBox="0 0 100 100" width="100%" height="100%" className="mo-app-glyph">
        <g transform="translate(0 2.5)" opacity="0.28">
          {renderGroupGlyph(theme.dark)}
        </g>
        {renderGroupGlyph('#ffffff')}
      </svg>
    </span>
  );
}
