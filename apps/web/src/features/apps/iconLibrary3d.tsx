export type MineralToneId = 'accent' | 'info' | 'success' | 'warning' | 'danger' | 'violet';

export interface AppIconTheme {
  tone: MineralToneId;
  wellBg: string;
  wellBorder: string;
  wellFg: string;
  wellIcon: string;
  highlight: string;
  light: string;
  mid: string;
  deep: string;
  dark: string;
  glow: string;
  accent: string;
}

export type JewelColorId =
  | 'cobalt'
  | 'sky'
  | 'teal'
  | 'green'
  | 'emerald'
  | 'amber'
  | 'orange'
  | 'crimson'
  | 'magenta'
  | 'violet'
  | 'indigo';

export const JEWEL_COLOR_ORDER: readonly JewelColorId[] = [
  'cobalt',
  'sky',
  'teal',
  'green',
  'amber',
  'orange',
  'crimson',
  'magenta',
  'violet',
  'indigo',
] as const;

function makeMineralTheme(
  tone: MineralToneId,
  highlight: string,
  light: string,
  mid: string,
  deep: string,
  dark: string,
  glow: string,
): AppIconTheme {
  return {
    tone,
    wellBg: `var(--mo-tone-${tone}-bg)`,
    wellBorder: `var(--mo-tone-${tone}-border)`,
    wellFg: `var(--mo-tone-${tone}-fg)`,
    wellIcon: `var(--mo-tone-${tone}-icon)`,
    highlight,
    light,
    mid,
    deep,
    dark,
    glow,
    accent: `var(--mo-tone-${tone}-fg)`,
  };
}

// Restrained matte-mineral ceramic 3D palette mapped to 6 canonical Quiet Mineral tones
export const JEWEL_COLOR_THEMES: Record<JewelColorId, AppIconTheme> = {
  cobalt: makeMineralTheme('accent', '#eef2f8', '#6f8ec2', '#4b6b9e', '#36507a', '#22334f', 'rgba(54, 80, 122, 0.16)'),
  indigo: makeMineralTheme('accent', '#eff1f7', '#7682b3', '#545f8f', '#3e476e', '#272d47', 'rgba(62, 71, 110, 0.16)'),
  sky: makeMineralTheme('info', '#eef4f6', '#6999ab', '#477688', '#335866', '#203842', 'rgba(51, 88, 102, 0.16)'),
  teal: makeMineralTheme('info', '#edf4f4', '#5e999a', '#3f7678', '#2d5859', '#1c3839', 'rgba(45, 88, 89, 0.16)'),
  green: makeMineralTheme('success', '#eef4ef', '#6b9d79', '#4a7a58', '#355c40', '#203a28', 'rgba(53, 92, 64, 0.16)'),
  emerald: makeMineralTheme('success', '#edf4f0', '#5c967e', '#3e735d', '#2d5645', '#1c382c', 'rgba(45, 86, 69, 0.16)'),
  amber: makeMineralTheme('warning', '#f7f3e8', '#bf9d58', '#9c7a36', '#755924', '#4a3715', 'rgba(117, 89, 36, 0.16)'),
  orange: makeMineralTheme('warning', '#f7f0ea', '#bd855b', '#99623b', '#734729', '#4a2d19', 'rgba(115, 71, 41, 0.16)'),
  crimson: makeMineralTheme('danger', '#f7ecec', '#b87678', '#965154', '#6f383a', '#452224', 'rgba(111, 56, 58, 0.16)'),
  violet: makeMineralTheme('violet', '#f2eff7', '#8d7cb5', '#6b5a94', '#504270', '#33294a', 'rgba(80, 66, 112, 0.16)'),
  magenta: makeMineralTheme('violet', '#f6eff5', '#a4779c', '#82567a', '#613d5b', '#3e263a', 'rgba(97, 61, 91, 0.16)'),
};

const COLOR_ALIASES: Record<string, JewelColorId> = {
  rose: 'crimson',
  red: 'crimson',
  copper: 'orange',
  blue: 'cobalt',
  purple: 'violet',
  cyan: 'teal',
  pink: 'magenta',
  gold: 'amber',
};

export function resolveJewelColor(value?: string | null): JewelColorId | null {
  if (!value) return null;
  const key = value.trim().toLowerCase();
  if (key in JEWEL_COLOR_THEMES) return key as JewelColorId;
  if (key in COLOR_ALIASES) return COLOR_ALIASES[key];
  return null;
}

export type IconLibraryGroup = 'all' | 'office' | 'creative' | 'tech' | 'business' | 'life';

export const ICON_LIBRARY_GROUPS: readonly IconLibraryGroup[] = [
  'all',
  'office',
  'creative',
  'tech',
  'business',
  'life',
] as const;

export type AppIconKey =
  | 'clapperboard'
  | 'compass'
  | 'kanban'
  | 'code'
  | 'shield'
  | 'trending'
  | 'calculator'
  | 'fileText'
  | 'table'
  | 'presentation'
  | 'mail'
  | 'calendar'
  | 'book'
  | 'scale'
  | 'languages'
  | 'camera'
  | 'mic'
  | 'palette'
  | 'penTool'
  | 'sparkles'
  | 'terminal'
  | 'database'
  | 'cpu'
  | 'globe'
  | 'bug'
  | 'megaphone'
  | 'shoppingBag'
  | 'briefcase'
  | 'pieChart'
  | 'users'
  | 'rocket'
  | 'graduationCap';

export interface PresetIcon3dDef {
  key: AppIconKey;
  group: Exclude<IconLibraryGroup, 'all'>;
  labelZh: string;
  labelEn: string;
  keywords: string[];
  defaultColor: JewelColorId;
  emoji: string;
}

export const ICON_LIBRARY_3D: readonly PresetIcon3dDef[] = [
  // Office & Docs (8)
  { key: 'table', group: 'office', labelZh: '表格', labelEn: 'Table', keywords: ['excel', 'sheet', 'csv', 'data', '表格', '公式'], defaultColor: 'green', emoji: '📑' },
  { key: 'fileText', group: 'office', labelZh: '文档', labelEn: 'Document', keywords: ['doc', 'word', 'note', 'report', '文档', '报告'], defaultColor: 'indigo', emoji: '📝' },
  { key: 'presentation', group: 'office', labelZh: '演示', labelEn: 'Slides', keywords: ['ppt', 'deck', 'keynote', 'slide', '演示', '汇报'], defaultColor: 'magenta', emoji: '🎯' },
  { key: 'kanban', group: 'office', labelZh: '看板', labelEn: 'Board', keywords: ['project', 'task', 'plan', 'jira', '看板', '排期'], defaultColor: 'amber', emoji: '📋' },
  { key: 'mail', group: 'office', labelZh: '邮件', labelEn: 'Mail', keywords: ['email', 'inbox', 'letter', 'outreach', '邮件', '信件'], defaultColor: 'sky', emoji: '✉️' },
  { key: 'calendar', group: 'office', labelZh: '日程', labelEn: 'Calendar', keywords: ['schedule', 'meeting', 'event', 'weekly', '日程', '周报'], defaultColor: 'indigo', emoji: '📅' },
  { key: 'book', group: 'office', labelZh: '知识库', labelEn: 'Book', keywords: ['wiki', 'handbook', 'sop', 'read', '读书', '手册'], defaultColor: 'cobalt', emoji: '📚' },
  { key: 'languages', group: 'office', labelZh: '翻译', labelEn: 'Translate', keywords: ['english', 'bilingual', 'i18n', 'translate', '翻译', '双语'], defaultColor: 'sky', emoji: '🌐' },

  // Creative & Media (6)
  { key: 'clapperboard', group: 'creative', labelZh: '视频', labelEn: 'Video', keywords: ['video', 'film', 'short', 'storyboard', '短视频', '脚本'], defaultColor: 'crimson', emoji: '🎬' },
  { key: 'camera', group: 'creative', labelZh: '摄影', labelEn: 'Camera', keywords: ['photo', 'cover', 'social', 'instagram', '小红书', '封面'], defaultColor: 'crimson', emoji: '📷' },
  { key: 'mic', group: 'creative', labelZh: '播客', labelEn: 'Audio', keywords: ['podcast', 'voice', 'audio', 'speech', '播客', '语音'], defaultColor: 'magenta', emoji: '🎙️' },
  { key: 'palette', group: 'creative', labelZh: '设计', labelEn: 'Design', keywords: ['ui', 'brand', 'poster', 'color', '设计', '海报'], defaultColor: 'magenta', emoji: '🎨' },
  { key: 'penTool', group: 'creative', labelZh: '写作', labelEn: 'Writer', keywords: ['copy', 'write', 'article', 'blog', '文案', '创作'], defaultColor: 'violet', emoji: '✒️' },
  { key: 'sparkles', group: 'creative', labelZh: '灵感', labelEn: 'Magic', keywords: ['ai', 'brainstorm', 'idea', 'magic', '灵感', '创意'], defaultColor: 'amber', emoji: '✨' },

  // Tech & Engineering (7)
  { key: 'code', group: 'tech', labelZh: '代码', labelEn: 'Code', keywords: ['dev', 'programming', 'frontend', 'backend', '开发', '编程'], defaultColor: 'emerald', emoji: '💻' },
  { key: 'shield', group: 'tech', labelZh: '安全测试', labelEn: 'Shield', keywords: ['qa', 'test', 'security', 'audit', '测试', '安全'], defaultColor: 'violet', emoji: '🛡️' },
  { key: 'terminal', group: 'tech', labelZh: '终端', labelEn: 'Terminal', keywords: ['cli', 'shell', 'devops', 'ops', '运维', '自动化'], defaultColor: 'emerald', emoji: '⌨️' },
  { key: 'database', group: 'tech', labelZh: '数据库', labelEn: 'Database', keywords: ['sql', 'db', 'warehouse', 'query', '数据库', '数仓'], defaultColor: 'teal', emoji: '🗄️' },
  { key: 'cpu', group: 'tech', labelZh: '架构', labelEn: 'System', keywords: ['chip', 'model', 'agent', 'system', '架构', '智能体'], defaultColor: 'cobalt', emoji: '⚙️' },
  { key: 'globe', group: 'tech', labelZh: '出海调研', labelEn: 'Globe', keywords: ['web', 'global', 'search', 'research', '出海', '调研'], defaultColor: 'sky', emoji: '🌍' },
  { key: 'bug', group: 'tech', labelZh: '排障', labelEn: 'Debug', keywords: ['issue', 'fix', 'error', 'debug', '报错', '调试'], defaultColor: 'amber', emoji: '🐞' },

  // Business & Growth (7)
  { key: 'trending', group: 'business', labelZh: '增长', labelEn: 'Growth', keywords: ['sales', 'kpi', 'revenue', 'chart', '销售', '增长'], defaultColor: 'orange', emoji: '📈' },
  { key: 'calculator', group: 'business', labelZh: '财务', labelEn: 'Finance', keywords: ['budget', 'tax', 'roi', 'cost', '财务', '预算'], defaultColor: 'teal', emoji: '📊' },
  { key: 'scale', group: 'business', labelZh: '法务', labelEn: 'Legal', keywords: ['contract', 'law', 'compliance', 'policy', '法务', '合同'], defaultColor: 'violet', emoji: '⚖️' },
  { key: 'megaphone', group: 'business', labelZh: '营销', labelEn: 'Marketing', keywords: ['ads', 'campaign', 'promo', 'brand', '营销', '投放'], defaultColor: 'orange', emoji: '📣' },
  { key: 'shoppingBag', group: 'business', labelZh: '电商', labelEn: 'Commerce', keywords: ['shop', 'product', 'store', 'sku', '电商', '选品'], defaultColor: 'orange', emoji: '🛍️' },
  { key: 'briefcase', group: 'business', labelZh: '招聘咨询', labelEn: 'Career', keywords: ['hr', 'interview', 'resume', 'consulting', '招聘', '简历'], defaultColor: 'amber', emoji: '💼' },
  { key: 'pieChart', group: 'business', labelZh: '复盘分析', labelEn: 'Analytics', keywords: ['bi', 'dashboard', 'metrics', 'review', '复盘', '分析'], defaultColor: 'emerald', emoji: '🥧' },

  // Strategy & Life (4)
  { key: 'compass', group: 'life', labelZh: '产品导航', labelEn: 'Compass', keywords: ['prd', 'strategy', 'product', 'roadmap', '产品', '规划'], defaultColor: 'cobalt', emoji: '🧭' },
  { key: 'users', group: 'life', labelZh: '团队社群', labelEn: 'Team', keywords: ['community', 'support', 'collab', 'crm', '团队', '社群'], defaultColor: 'cobalt', emoji: '👥' },
  { key: 'rocket', group: 'life', labelZh: '发布启航', labelEn: 'Launch', keywords: ['startup', 'release', 'launch', 'boost', '发布', '创业'], defaultColor: 'crimson', emoji: '🚀' },
  { key: 'graduationCap', group: 'life', labelZh: '学习培训', labelEn: 'Learning', keywords: ['course', 'tutor', 'exam', 'study', '学习', '培训'], defaultColor: 'indigo', emoji: '🎓' },
] as const;

const ICON_DEF_MAP = new Map<AppIconKey, PresetIcon3dDef>(
  ICON_LIBRARY_3D.map((item) => [item.key, item]),
);

export const ALL_APP_ICONS: readonly AppIconKey[] = ICON_LIBRARY_3D.map((i) => i.key);

export const APP_COLOR_BY_ICON: Record<AppIconKey, JewelColorId> = Object.fromEntries(
  ICON_LIBRARY_3D.map((i) => [i.key, i.defaultColor]),
) as Record<AppIconKey, JewelColorId>;

export const ICON_EMOJI_MAP: Record<AppIconKey, string> = Object.fromEntries(
  ICON_LIBRARY_3D.map((i) => [i.key, i.emoji]),
) as Record<AppIconKey, string>;

export const APP_ICON_THEMES: Record<AppIconKey, AppIconTheme> = Object.fromEntries(
  ICON_LIBRARY_3D.map((i) => [i.key, JEWEL_COLOR_THEMES[i.defaultColor]]),
) as Record<AppIconKey, AppIconTheme>;

export function getPresetIconDef(icon: AppIconKey): PresetIcon3dDef {
  return ICON_DEF_MAP.get(icon) ?? ICON_DEF_MAP.get('compass')!;
}

export function resolveIconTheme(icon: AppIconKey, colorOverride?: string | null): AppIconTheme {
  const jewel = resolveJewelColor(colorOverride);
  if (jewel) return JEWEL_COLOR_THEMES[jewel];
  return APP_ICON_THEMES[icon] ?? JEWEL_COLOR_THEMES.cobalt;
}

export const SQUIRCLE = 'M27 8H73Q90 8 90 25V69Q90 86 73 86H27Q10 86 10 69V25Q10 8 27 8Z';
const COMPASS_DISC = 'M50 7a40 40 0 1 1 0 80 40 40 0 1 1 0-80';
const SHIELD_BODY = 'M50 5Q67 15 88 18V43Q88 73 50 90Q12 73 12 43V18Q33 15 50 5Z';
const DOC_BODY = 'M24 8H61L84 31V70Q84 86 68 86H28Q12 86 12 70V24Q12 8 24 8Z';
const STAGE_SCREEN = 'M19 10H81Q92 10 92 21V59Q92 70 81 70H19Q8 70 8 59V21Q8 10 19 10Z';

export function getIcon3dBodyPath(icon: AppIconKey): string {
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

export function renderIcon3dGlyph(icon: AppIconKey, theme: AppIconTheme, fill: string) {
  switch (icon) {
    case 'clapperboard':
      return (
        <g>
          <path d="M12 29H88V36H12Z" fill={fill} opacity="0.28" />
          <path d="M22 8L34 8L24 29H12ZM46 8L58 8L48 29H36ZM70 8L82 8L72 29H60Z" fill={fill} opacity="0.42" />
          <path d="M41 44Q41 40 45 42L66 54Q70 56 66 59L45 71Q41 73 41 69Z" fill={fill} />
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
          <path d="M67.5 61L70 63.5L74.8 58.5" fill="none" stroke={theme.deep} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    case 'code':
      return (
        <g fill="none" stroke={fill} strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M35 33L21 47L35 61" />
          <path d="M65 33L79 47L65 61" />
          <path d="M55 27L45 67" strokeWidth="6.5" opacity="0.88" />
        </g>
      );
    case 'shield':
      return (
        <path d="M32 48L44 60L69 34" fill="none" stroke={fill} strokeWidth="9.5" strokeLinecap="round" strokeLinejoin="round" />
      );
    case 'trending':
      return (
        <g>
          <path d="M22 68H78" stroke={fill} strokeWidth="3.5" strokeLinecap="round" opacity="0.32" />
          <path d="M23 62L41 44L53 54L75 29" fill="none" stroke={fill} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M61 28H77V44" fill="none" stroke={fill} strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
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
    case 'mail':
      return (
        <g>
          <rect x="20" y="27" width="60" height="40" rx="8" fill={fill} opacity="0.92" />
          <path d="M23 32L50 51L77 32" fill="none" stroke={theme.mid} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    case 'calendar':
      return (
        <g fill={fill}>
          <rect x="22" y="27" width="56" height="43" rx="8" opacity="0.9" />
          <rect x="22" y="27" width="56" height="13" rx="6" fill={theme.dark} opacity="0.28" />
          <rect x="33" y="18" width="7" height="14" rx="3.5" />
          <rect x="60" y="18" width="7" height="14" rx="3.5" />
          <circle cx="36" cy="51" r="4.5" fill={theme.mid} />
          <circle cx="50" cy="51" r="4.5" fill={theme.mid} />
          <circle cx="64" cy="51" r="4.5" fill={theme.mid} />
          <circle cx="36" cy="61" r="4.5" fill={theme.mid} opacity="0.6" />
          <circle cx="50" cy="61" r="4.5" fill={theme.mid} opacity="0.6" />
        </g>
      );
    case 'book':
      return (
        <g fill={fill}>
          <path d="M22 25Q36 22 48 29V69Q36 62 22 65Z" opacity="0.95" />
          <path d="M78 25Q64 22 52 29V69Q64 62 78 65Z" opacity="0.78" />
          <rect x="28" y="37" width="14" height="4.5" rx="2.2" fill={theme.mid} opacity="0.55" />
          <rect x="28" y="47" width="14" height="4.5" rx="2.2" fill={theme.mid} opacity="0.55" />
        </g>
      );
    case 'scale':
      return (
        <g fill={fill}>
          <rect x="46.5" y="21" width="7" height="44" rx="3.5" />
          <rect x="31" y="62" width="38" height="8" rx="4" />
          <rect x="24" y="27" width="52" height="6" rx="3" />
          <path d="M29 33L19 52H39Z" opacity="0.88" />
          <path d="M71 33L61 52H81Z" opacity="0.88" />
        </g>
      );
    case 'languages':
      return (
        <g>
          <path d="M22 30H52" stroke={fill} strokeWidth="6" strokeLinecap="round" />
          <path d="M37 22V30" stroke={fill} strokeWidth="6" strokeLinecap="round" />
          <path d="M46 30C44 43 35 53 23 57" fill="none" stroke={fill} strokeWidth="6" strokeLinecap="round" />
          <path d="M28 38C32 45 38 51 46 55" fill="none" stroke={fill} strokeWidth="5.5" strokeLinecap="round" opacity="0.82" />
          <path d="M51 70L63 39L75 70" fill="none" stroke={fill} strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M55 60H71" stroke={fill} strokeWidth="5.5" strokeLinecap="round" />
        </g>
      );
    case 'camera':
      return (
        <g fill={fill}>
          <path d="M36 25H64L68 33H74Q82 33 82 41V61Q82 69 74 69H26Q18 69 18 61V41Q18 33 26 33H32Z" opacity="0.94" />
          <circle cx="50" cy="51" r="12.5" fill={theme.mid} />
          <circle cx="50" cy="51" r="7" fill={theme.highlight} opacity="0.95" />
          <circle cx="71" cy="41" r="3" fill={theme.mid} opacity="0.7" />
        </g>
      );
    case 'mic':
      return (
        <g>
          <rect x="39" y="19" width="22" height="33" rx="11" fill={fill} />
          <path d="M30 44C30 57 39 63 50 63C61 63 70 57 70 44" fill="none" stroke={fill} strokeWidth="6" strokeLinecap="round" />
          <path d="M50 63V73M39 73H61" stroke={fill} strokeWidth="6" strokeLinecap="round" />
        </g>
      );
    case 'palette':
      return (
        <g>
          <path d="M50 20C32 20 19 32 19 48C19 63 31 73 45 73C51 73 54 69 54 64C54 60 56 57 61 57H68C76 57 81 51 81 44C81 31 67 20 50 20Z" fill={fill} opacity="0.95" />
          <circle cx="35" cy="42" r="5" fill={theme.mid} />
          <circle cx="48" cy="33" r="5" fill={theme.deep} />
          <circle cx="64" cy="38" r="5" fill={theme.light} />
          <circle cx="36" cy="57" r="5" fill={theme.dark} opacity="0.75" />
        </g>
      );
    case 'penTool':
      return (
        <g>
          <path d="M50 18L73 54L50 72L27 54Z" fill={fill} opacity="0.94" />
          <path d="M50 18V51" stroke={theme.mid} strokeWidth="5" strokeLinecap="round" />
          <circle cx="50" cy="50" r="6" fill={theme.mid} />
          <rect x="33" y="69" width="34" height="7" rx="3.5" fill={fill} opacity="0.78" />
        </g>
      );
    case 'sparkles':
      return (
        <g fill={fill}>
          <path d="M46 18Q49 39 70 42Q49 45 46 66Q43 45 22 42Q43 39 46 18Z" />
          <path d="M70 54Q72 63 81 65Q72 67 70 76Q68 67 59 65Q68 63 70 54Z" opacity="0.88" />
          <circle cx="29" cy="65" r="5" opacity="0.78" />
        </g>
      );
    case 'terminal':
      return (
        <g fill="none" stroke={fill} strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M24 33L41 47L24 61" />
          <path d="M49 61H76" />
        </g>
      );
    case 'database':
      return (
        <g fill={fill}>
          <ellipse cx="50" cy="27" rx="28" ry="10.5" opacity="0.98" />
          <path d="M22 33V45C22 51 34.5 55.5 50 55.5C65.5 55.5 78 51 78 45V33C72 38.5 62 41 50 41C38 41 28 38.5 22 33Z" opacity="0.8" />
          <path d="M22 51V63C22 69 34.5 73.5 50 73.5C65.5 73.5 78 69 78 63V51C72 56.5 62 59 50 59C38 59 28 56.5 22 51Z" opacity="0.68" />
        </g>
      );
    case 'cpu':
      return (
        <g fill={fill}>
          <rect x="31" y="28" width="38" height="38" rx="9" opacity="0.96" />
          <rect x="42" y="39" width="16" height="16" rx="4" fill={theme.mid} />
          <rect x="38" y="17" width="6" height="10" rx="3" />
          <rect x="56" y="17" width="6" height="10" rx="3" />
          <rect x="38" y="67" width="6" height="10" rx="3" />
          <rect x="56" y="67" width="6" height="10" rx="3" />
          <rect x="19" y="35" width="10" height="6" rx="3" />
          <rect x="19" y="53" width="10" height="6" rx="3" />
          <rect x="71" y="35" width="10" height="6" rx="3" />
          <rect x="71" y="53" width="10" height="6" rx="3" />
        </g>
      );
    case 'globe':
      return (
        <g fill="none" stroke={fill} strokeWidth="5.2" strokeLinecap="round">
          <circle cx="50" cy="47" r="26" />
          <ellipse cx="50" cy="47" rx="12" ry="26" opacity="0.88" />
          <path d="M25 47H75M28 34H72M28 60H72" opacity="0.82" />
        </g>
      );
    case 'bug':
      return (
        <g>
          <ellipse cx="50" cy="52" rx="18" ry="21" fill={fill} opacity="0.95" />
          <path d="M39 32Q50 22 61 32" fill={fill} opacity="0.85" />
          <path d="M50 38V68" stroke={theme.mid} strokeWidth="4.5" strokeLinecap="round" />
          <path d="M21 44H33M67 44H79M21 58H33M67 58H79M25 32L35 39M75 32L65 39" stroke={fill} strokeWidth="5.2" strokeLinecap="round" />
        </g>
      );
    case 'megaphone':
      return (
        <g fill={fill}>
          <path d="M24 41L68 23Q73 21 73 27V63Q73 69 68 67L24 49Z" opacity="0.95" />
          <rect x="20" y="39" width="10" height="14" rx="4" />
          <path d="M32 52L38 71Q39 74 44 73L47 72Q50 71 49 67L44 52Z" opacity="0.86" />
        </g>
      );
    case 'shoppingBag':
      return (
        <g>
          <path d="M36 33V27C36 19.5 42 16 50 16C58 16 64 19.5 64 27V33" fill="none" stroke={fill} strokeWidth="6" strokeLinecap="round" />
          <path d="M23 33H77L73 68Q72 74 66 74H34Q28 74 27 68Z" fill={fill} opacity="0.94" />
          <rect x="41" y="45" width="18" height="6" rx="3" fill={theme.mid} opacity="0.55" />
        </g>
      );
    case 'briefcase':
      return (
        <g>
          <path d="M38 30V24Q38 20 43 20H57Q62 20 62 24V30" fill="none" stroke={fill} strokeWidth="6" strokeLinecap="round" />
          <rect x="19" y="31" width="62" height="39" rx="9" fill={fill} opacity="0.95" />
          <path d="M19 46Q50 54 81 46" fill="none" stroke={theme.mid} strokeWidth="5" opacity="0.55" />
          <rect x="44" y="44" width="12" height="9" rx="3" fill={theme.mid} />
        </g>
      );
    case 'pieChart':
      return (
        <g fill={fill}>
          <path d="M47 22A25 25 0 1 0 72 50H47Z" opacity="0.92" />
          <path d="M53 19A25 25 0 0 1 78 44H53Z" opacity="0.68" />
        </g>
      );
    case 'users':
      return (
        <g fill={fill}>
          <circle cx="29" cy="40" r="8.2" opacity="0.8" />
          <path d="M16 63.5C16 55.2 21.8 50.5 29 50.5C33.4 50.5 37.2 52.3 39.4 55.4L34 67H19.5Q16 67 16 63.5Z" opacity="0.78" />
          <circle cx="71" cy="40" r="8.2" opacity="0.8" />
          <path d="M84 63.5C84 55.2 78.2 50.5 71 50.5C66.6 50.5 62.8 52.3 60.6 55.4L66 67H80.5Q84 67 84 63.5Z" opacity="0.78" />
          <circle cx="50" cy="34" r="10.8" />
          <path d="M31.5 65.5C31.5 54.6 39.5 47.5 50 47.5C60.5 47.5 68.5 54.6 68.5 65.5Q68.5 70 64 70H36Q31.5 70 31.5 65.5Z" />
        </g>
      );
    case 'rocket':
      return (
        <g fill={fill}>
          <path d="M50 16Q67 31 64 55L58 63H42L36 55Q33 31 50 16Z" />
          <path d="M36 47L23 59V68L39 60ZM64 47L77 59V68L61 60Z" opacity="0.82" />
          <circle cx="50" cy="39" r="6" fill={theme.mid} />
          <path d="M44 66L50 78L56 66Z" opacity="0.78" />
        </g>
      );
    case 'graduationCap':
      return (
        <g fill={fill}>
          <path d="M50 22L83 38L50 54L17 38Z" opacity="0.96" />
          <path d="M31 46V60Q50 70 69 60V46L50 55Z" opacity="0.8" />
          <path d="M77 41V62" stroke={fill} strokeWidth="5.2" strokeLinecap="round" />
          <circle cx="77" cy="64" r="4" />
        </g>
      );
  }
}
