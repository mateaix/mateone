import {
  APP_ICON_THEMES,
  JEWEL_COLOR_ORDER,
  JEWEL_COLOR_THEMES,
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

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'h-[18px] w-[18px] rounded-[5px]',
  sm: 'h-[30px] w-[30px] rounded-lg',
  md: 'h-[42px] w-[42px] rounded-xl',
  lg: 'h-[54px] w-[54px] rounded-2xl',
};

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
  const theme = getAppIconTheme(icon, color);
  const colorId = resolveJewelColor(color) ?? getPresetIconDef(icon).defaultColor;

  return (
    <span
      className={`mo-app-emblem ${SIZE_CLASSES[size]}`}
      data-live={live}
      data-size={size}
      data-app-icon={icon}
      data-app-color={colorId}
      data-app-tone={theme.tone}
      style={{
        backgroundColor: theme.wellBg,
        borderColor: theme.wellBorder,
      }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100" width="100%" height="100%" className="mo-app-glyph">
        <g transform="translate(50 50) scale(0.76) translate(-50 -50)">
          {renderIcon3dGlyph(icon, theme, theme.wellIcon)}
        </g>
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
  const colorId = normalizeComboColor(color);
  const theme = COMBO_COLOR_THEMES[colorId];

  return (
    <span
      className={`mo-app-emblem ${SIZE_CLASSES[size]}`}
      data-live={live}
      data-size={size}
      data-combo-color={colorId}
      data-app-tone={theme.tone}
      style={{
        backgroundColor: theme.wellBg,
        borderColor: theme.wellBorder,
      }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100" width="100%" height="100%" className="mo-app-glyph">
        <g transform="translate(50 50) scale(0.76) translate(-50 -50)">
          {renderIcon3dGlyph('users', theme, theme.wellIcon)}
        </g>
      </svg>
    </span>
  );
}
