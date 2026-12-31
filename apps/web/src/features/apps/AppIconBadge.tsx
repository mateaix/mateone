import { useId } from 'react';
import {
  APP_ICON_THEMES,
  JEWEL_COLOR_ORDER,
  JEWEL_COLOR_THEMES,
  SQUIRCLE,
  getIcon3dBodyPath,
  getPresetIconDef,
  renderIcon3dGlyph,
  resolveIconTheme,
  resolveJewelColor,
  type AppIconKey,
  type AppIconTheme,
  type JewelColorId,
  type MineralToneId,
} from './iconLibrary3d';
import './appIconBadge.css';

export type { AppIconTheme, JewelColorId, MineralToneId };
export { APP_ICON_THEMES, JEWEL_COLOR_ORDER, JEWEL_COLOR_THEMES, resolveJewelColor };

export function getAppIconTheme(icon: AppIconKey, color?: string | null): AppIconTheme {
  return resolveIconTheme(icon, color);
}

export function AppIconBadge({
  icon,
  color,
  size = 'md',
  live = false,
}: {
  icon: AppIconKey;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  live?: boolean;
}) {
  const uid = useId();
  const theme = getAppIconTheme(icon, color);
  const colorId = resolveJewelColor(color) ?? getPresetIconDef(icon).defaultColor;
  const body = getIcon3dBodyPath(icon);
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
      data-app-color={colorId}
      data-app-tone={theme.tone}
      style={{ '--mo-app-glow': theme.glow } as React.CSSProperties}
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100" width="100%" height="100%">
        <defs>
          <linearGradient id={faceId} x1="12%" y1="0%" x2="88%" y2="100%">
            <stop offset="0%" stopColor={theme.highlight} stopOpacity="0.72" />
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
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>

        {icon === 'presentation' && (
          <g fill={`url(#${edgeId})`}>
            <path d="M46 70H54V82H46Z" />
            <path d="M31 82Q50 78 69 82Q71 86 68 89Q50 85 32 89Q29 86 31 82Z" />
          </g>
        )}

        {/* Extruded 3D side bezel */}
        <path
          d={body}
          transform="translate(0 5.5)"
          fill={`url(#${edgeId})`}
          stroke={theme.dark}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {/* Matte-mineral sculpted face */}
        <path
          d={body}
          fill={`url(#${faceId})`}
          stroke={theme.highlight}
          strokeOpacity="0.48"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Soft matte-ceramic top sheen */}
        <path
          d={body}
          fill={`url(#${sheenId})`}
          transform="translate(0 1.5) scale(0.92)"
          style={{ transformOrigin: '50px 16px' }}
        />
      </svg>

      {/* Elevated white embossed foreground glyph */}
      <svg viewBox="0 0 100 100" width="100%" height="100%" className="mo-app-glyph">
        <g transform="translate(0 2.5)" opacity="0.24">
          {renderIcon3dGlyph(icon, theme, theme.dark)}
        </g>
        {renderIcon3dGlyph(icon, theme, '#ffffff')}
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
  cobalt: JEWEL_COLOR_THEMES.cobalt,
  violet: JEWEL_COLOR_THEMES.violet,
  emerald: JEWEL_COLOR_THEMES.emerald,
  amber: JEWEL_COLOR_THEMES.amber,
  crimson: JEWEL_COLOR_THEMES.crimson,
  teal: JEWEL_COLOR_THEMES.teal,
  magenta: JEWEL_COLOR_THEMES.magenta,
};

export function normalizeComboColor(value?: string | null): ComboColorId {
  if (value && value in COMBO_COLOR_THEMES) {
    return value as ComboColorId;
  }
  return 'cobalt';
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
      data-app-tone={theme.tone}
      style={{ '--mo-app-glow': theme.glow } as React.CSSProperties}
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100" width="100%" height="100%">
        <defs>
          <linearGradient id={faceId} x1="12%" y1="0%" x2="88%" y2="100%">
            <stop offset="0%" stopColor={theme.highlight} stopOpacity="0.72" />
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
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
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
          strokeOpacity="0.48"
          strokeWidth="1.5"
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
        <g transform="translate(0 2.5)" opacity="0.24">
          {renderIcon3dGlyph('users', theme, theme.dark)}
        </g>
        {renderIcon3dGlyph('users', theme, '#ffffff')}
      </svg>
    </span>
  );
}
