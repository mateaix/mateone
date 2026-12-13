import { useId } from 'react';
import { COMPANION_AVATAR_COLORS, resolveCompanionColorPreset } from './companionTypes';
import './companionAvatar.css';

// Keep the original emoji as portable identifiers for profiles and Markdown exports.
const disk = 'M50 7a40 40 0 1 1 0 80 40 40 0 1 1 0-80';
const icons = [
  ['🤖', '机芯', 'Core', 'M28 17H72Q88 17 88 34V64Q88 80 72 80H28Q12 80 12 64V34Q12 17 28 17', 50, 49, 1.04],
  [
    '🏗️',
    '层构',
    'Layers',
    'M8 35Q4 31 11 27L45 10Q50 7 55 10L89 27Q96 31 92 35L55 55Q50 58 45 55Z',
    50,
    32,
    0.74,
  ],
  ['🛡️', '守护', 'Guard', 'M50 5Q66 15 87 18V43Q87 73 50 90Q13 73 13 43V18Q34 15 50 5', 50, 44, 0.97],
  ['🔬', '原子', 'Atom', 'M50 20a27 27 0 1 1 0 54 27 27 0 1 1 0-54', 50, 47, 0.8],
  [
    '🎨',
    '花簇',
    'Bloom',
    'M36 16Q50 -6 64 16Q90 10 86 36Q106 50 85 62Q88 85 64 80Q50 99 36 80Q11 86 15 62Q-6 50 14 36Q9 10 36 16',
    50,
    47,
    1.04,
  ],
  ['⚡', '闪电', 'Flash', 'M51 6H83L61 35H89L30 93L42 57H12Z', 48, 42, 0.62],
  ['🧠', '云端', 'Cloud', 'M26 78C-3 78 -2 39 20 37C20 6 64 1 72 30C101 28 104 78 77 78Z', 50, 51, 0.96],
  ['🔍', '洞察', 'Lens', 'M42 6a35 35 0 1 1 0 70 35 35 0 1 1 0-70', 42, 41, 0.95],
  [
    '🛠️',
    '齿轮',
    'Gear',
    'M40 5H60L63 16L73 20L84 16L95 34L86 43V53L95 62L84 80L73 76L63 80L60 91H40L37 80L27 76L16 80L5 62L14 53V43L5 34L16 16L27 20L37 16Z',
    50,
    48,
    0.93,
  ],
  ['🧭', '导航', 'Compass', disk, 50, 47, 0.86],
  [
    '📐',
    '棱镜',
    'Prism',
    'M44 6Q50 1 56 6L92 42Q97 47 92 52L56 88Q50 93 44 88L8 52Q3 47 8 42Z',
    50,
    47,
    0.82,
  ],
  ['🚀', '启航', 'Launch', 'M50 3Q79 22 75 65L63 78H37L25 65Q21 22 50 3', 50, 46, 0.73],
  ['🪐', '星环', 'Saturn', 'M50 11a35 35 0 1 1 0 70 35 35 0 1 1 0-70', 50, 42, 0.88],
  [
    '🐱',
    '灵猫',
    'Cat',
    'M12 48L15 9Q16 4 22 9L39 22Q50 19 61 22L78 9Q84 4 85 9L88 48Q93 85 50 85Q7 85 12 48',
    50,
    52,
    1.04,
  ],
  ['👑', '王冠', 'Crown', 'M8 21L32 38L50 8L68 38L92 21L81 79Q50 86 19 79Z', 50, 57, 0.87],
  [
    '⭐',
    '星芒',
    'Star',
    'M50 2Q54 2 66 28L94 34Q99 36 78 59L79 87Q78 92 50 78Q22 92 21 87L22 59Q1 36 6 34L34 28Q46 2 50 2',
    50,
    51,
    0.81,
  ],
] as const;

const mark =
  'M10 50V29a13 13 0 0 1 22-9.38A13 13 0 0 1 54 29v16l-9 5V29a4.25 4.25 0 0 0-8.5 0v16l-9 5V29a4.25 4.25 0 0 0-8.5 0v16l-9 5Z';
export function findIcon(value?: string | null) {
  const id = value?.trim().replaceAll('\uFE0F', '');
  return icons.find(([key]) => key.replaceAll('\uFE0F', '') === id);
}

export function CompanionAvatar({
  emoji,
  color,
  name = '',
  live = false,
}: {
  emoji?: string | null;
  color?: string | null;
  name?: string;
  live?: boolean;
}) {
  const uid = useId();
  const icon = findIcon(emoji);
  const tone = resolveCompanionColorPreset(color);
  if (!icon)
    return (
      <span className="mate-initial" style={{ background: tone.bg }}>
        {emoji?.trim() || Array.from(name.trim())[0]?.toUpperCase() || 'M'}
      </span>
    );
  const [key, , , path, x, y, size] = icon;
  const face = `url(#${uid}-face)`;
  const edge = `url(#${uid}-edge)`;
  const rim = { stroke: face, fill: 'none', strokeWidth: 6, strokeLinecap: 'round' } as const;
  return (
    <span className="mate-icon" data-live={live} data-motion={icon[2]} aria-hidden="true">
      {live &&
        [4, 2].map((depth) => (
          <svg key={depth} viewBox="0 0 100 100" style={{ transform: `translateZ(-${depth}px)` }}>
            <path d={path} transform="translate(0 5)" fill={tone.dark} />
          </svg>
        ))}
      <svg viewBox="0 0 100 100" width="100%" height="100%">
        <defs>
          <linearGradient id={uid + '-face'} x1="15%" y1="0%" x2="80%" y2="100%">
            <stop stopColor="#fff" />
            <stop offset=".28" stopColor={tone.light} />
            <stop offset=".72" stopColor={tone.mid} />
            <stop offset="1" stopColor={tone.light} />
          </linearGradient>
          <linearGradient id={uid + '-edge'}>
            <stop stopColor={tone.mid} />
            <stop offset=".22" stopColor={tone.dark} />
            <stop offset=".75" stopColor={tone.dark} />
            <stop offset="1" stopColor={tone.mid} />
          </linearGradient>
        </defs>
        {key === '🤖' && (
          <g fill={edge}>
            <rect x="3" y="34" width="94" height="32" rx="10" />
            <path d="M47 8h6v17h-6z" />
            <circle cx="50" cy="9" r="7" fill={face} />
          </g>
        )}
        {key === '🔍' && <path d="M65 65L86 86" stroke={edge} strokeWidth="17" strokeLinecap="round" />}
        {key === '🚀' && (
          <>
            <path d="M26 43L9 69V88L35 72H65L91 88V69L74 43" fill={edge} />
            <path className="mate-flame" d="M40 80L50 97L60 80" fill={face} />
          </>
        )}
        {key === '🏗️' &&
          [34, 17].map((offset) => (
            <g className="mate-layer" key={offset} transform={`translate(0 ${offset})`}>
              <path d={path} fill={edge} stroke={tone.dark} strokeWidth="5" />
              <path d={path} fill={face} />
            </g>
          ))}
        {key === '🔬' &&
          [-45, 45].map((a) => (
            <ellipse key={a} cx="50" cy="47" rx="49" ry="22" {...rim} transform={`rotate(${a} 50 47)`} />
          ))}
        {key === '🪐' && (
          <ellipse
            cx="50"
            cy="49"
            rx="49"
            ry="16"
            transform="rotate(-23 50 49)"
            stroke={tone.dark}
            fill="none"
            strokeWidth="6"
          />
        )}
        <path
          d={path}
          transform="translate(0 5)"
          fill={edge}
          stroke={tone.dark}
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path d={path} fill={face} stroke={tone.light} strokeWidth="1.8" strokeLinejoin="round" />
        {key === '🧭' && (
          <g className="mate-needle" fill={tone.dark}>
            <path d="M43 25L50 10L57 25ZM43 69L50 84L57 69Z" />
          </g>
        )}
        {key === '🪐' && <path d="M1 49A49 16 0 0 0 99 49" transform="rotate(-23 50 49)" {...rim} />}
        {key === '📐' && <path d="M50 5L93 47L50 88L73 47Z" fill={tone.dark} opacity=".42" />}
        {key === '🛠️' && <circle cx="50" cy="48" r="30" fill="none" stroke={tone.dark} strokeWidth="3" />}
        {key === '🐱' && <path d="M20 17L31 25L19 31ZM80 17L69 25L81 31Z" fill={tone.dark} />}
      </svg>
      <svg viewBox="0 0 100 100" width="100%" height="100%" className="mate-mark">
        <g transform={`translate(${x} ${y}) scale(${size}) translate(-26 -32) skewX(-10)`}>
          <path d={mark} fill="white" opacity=".72" transform="translate(0 2)" />
          <path d={mark} fill={tone.dark} />
        </g>
      </svg>
    </span>
  );
}

export function AvatarPicker({
  emoji,
  color,
  name,
  isZh,
  setEmoji,
  setColor,
}: {
  emoji: string;
  color: string;
  name: string;
  isZh: boolean;
  setEmoji: (v: string) => void;
  setColor: (v: string) => void;
}) {
  const current = findIcon(emoji);
  const tone = resolveCompanionColorPreset(color);
  return (
    <div className="mate-picker">
      <div
        className="mate-preview"
        style={{ background: `linear-gradient(115deg, ${tone.bg}, var(--mo-bg-surface))` }}
      >
        <div className="mate-sample">
          <CompanionAvatar key={emoji + color} live emoji={emoji} name={name} color={color} />
        </div>
        <div>
          <strong>
            {current
              ? current[isZh ? 1 : 2]
              : emoji
                ? isZh
                  ? '自定义'
                  : 'Custom'
                : isZh
                  ? '首字母'
                  : 'Initial'}
          </strong>
          <div>{isZh ? tone.labelZh : tone.labelEn}</div>
        </div>
        <button type="button" onClick={() => setEmoji('')} aria-pressed={!emoji}>
          {isZh ? '用首字母' : 'Use initial'}
        </button>
      </div>
      <div className="mate-grid" role="group" aria-label={isZh ? '伙伴图标' : 'Companion icons'}>
        {icons.map(([key, zh, en]) => (
          <button
            type="button"
            key={key}
            aria-label={isZh ? zh : en}
            title={isZh ? zh : en}
            aria-pressed={current?.[0] === key}
            onClick={() => setEmoji(key)}
          >
            <CompanionAvatar emoji={key} color={color} />
          </button>
        ))}
      </div>
      <div className="mate-tones" role="group" aria-label={isZh ? '主题色调' : 'Color themes'}>
        {COMPANION_AVATAR_COLORS.map((c) => (
          <button type="button" key={c.id} aria-pressed={tone.id === c.id} onClick={() => setColor(c.id)}>
            <span style={{ background: `linear-gradient(145deg,${c.light},${c.mid} 52%,${c.dark})` }} />
            {isZh ? c.labelZh : c.labelEn}
          </button>
        ))}
      </div>
    </div>
  );
}
