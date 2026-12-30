import { Brain, Database, FileCode2, GitCompare, Puzzle, Terminal, Wrench } from 'lucide-react';
import { AppIconBadge } from '../apps/AppIconBadge';
import { CompanionAvatar } from '../bots/CompanionAvatar';
import { useI18n } from '../../i18n';
import type { AtResourceItem, SlashCommandItem } from './composerPalette';

const BUILTIN_DISK_SKILL_DESC_ZH: Record<string, string> = {
  'plugin-creator': '通过对话创建并打包可复用的扩展插件',
  'skill-creator': '设计并生成可一键调用的专属能力说明',
  'theme-creator': '定制 MateOne 浅色/深色主题配色方案',
  learn: '沉淀你的偏好与工作习惯，让助手越用越顺手',
};

export function SlashCommandPopover({
  items,
  focusedIndex,
  onSelect,
  placement = 'above',
}: {
  items: SlashCommandItem[];
  focusedIndex: number;
  onSelect: (item: SlashCommandItem) => void;
  placement?: 'above' | 'below';
}) {
  const { locale, t } = useI18n();
  const posClass = placement === 'below' ? 'top-full mt-2' : 'bottom-full mb-2';

  return (
    <div
      className={`absolute left-0 right-0 z-30 ${posClass} overflow-hidden rounded-xl border shadow-xl`}
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-composer-border)',
      }}
      role="listbox"
      aria-label={t('chat.slashHint')}
    >
      <div
        className="flex items-center justify-between border-b px-3 py-1.5 text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        <span className="font-medium">{t('chat.slashHint')}</span>
        <span>{t('chat.paletteNavHint')}</span>
      </div>
      <div className="max-h-[276px] overflow-y-auto p-1.5">
        {items.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('chat.noMatches')}
          </div>
        ) : (
          items.map((item, idx) => {
            const focused = idx === focusedIndex;
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={focused}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(item);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs ${
                  focused ? '' : 'mo-hover'
                }`}
                style={{
                  backgroundColor: focused ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {item.name === 'app' || item.name === 'app-creator' ? (
                    <AppIconBadge icon="sparkles" color="amber" size="xs" />
                  ) : item.category === 'skill' ? (
                    <Puzzle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-tone-violet-icon)' }} />
                  ) : (
                    <Terminal className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
                  )}
                  <span className="shrink-0 font-mono font-semibold">/{item.name}</span>
                  <span className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {item.descKey
                      ? t(item.descKey)
                      : locale.startsWith('zh')
                        ? BUILTIN_DISK_SKILL_DESC_ZH[item.name.toLowerCase()] || item.descriptionZh
                        : item.description}
                  </span>
                </div>
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    color: 'var(--mo-fg-muted)',
                  }}
                >
                  {item.category === 'skill'
                    ? t('palette.badge.skill')
                    : item.actionKind === 'action'
                      ? t('palette.kindAction')
                      : t('palette.kindTemplate')}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

function ResourceTypeIcon({ item }: { item: AtResourceItem }) {
  if (item.type === 'git-diff') return <GitCompare className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-tone-warning-icon)' }} />;
  if (item.type === 'bot') {
    return (
      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
        <CompanionAvatar emoji={item.avatarEmoji ?? null} color={item.avatarColor ?? 'indigo'} name={item.name} />
      </span>
    );
  }
  if (item.type === 'db') return <Database className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-tone-success-icon)' }} />;
  if (item.type === 'skill') return <Puzzle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-tone-violet-icon)' }} />;
  if (item.type === 'mcp') return <Wrench className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-tone-info-icon)' }} />;
  if (item.type === 'memory') return <Brain className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-tone-violet-icon)' }} />;
  return <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />;
}

export function AtMentionPopover({
  items,
  focusedIndex,
  onSelect,
  placement = 'above',
}: {
  items: AtResourceItem[];
  focusedIndex: number;
  onSelect: (item: AtResourceItem) => void;
  placement?: 'above' | 'below';
}) {
  const { t } = useI18n();
  const posClass = placement === 'below' ? 'top-full mt-2' : 'bottom-full mb-2';

  const typeLabel = (type: AtResourceItem['type']) => {
    if (type === 'git-diff') return t('palette.type.gitDiff');
    if (type === 'bot') return t('palette.type.bot');
    if (type === 'db') return t('palette.type.db');
    if (type === 'skill') return t('palette.type.skill');
    if (type === 'mcp') return t('palette.type.mcp');
    if (type === 'memory') return t('palette.type.memory');
    return t('palette.type.file');
  };

  return (
    <div
      className={`absolute left-0 right-0 z-30 ${posClass} overflow-hidden rounded-xl border shadow-xl`}
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-composer-border)',
      }}
      role="listbox"
      aria-label={t('chat.atHint')}
    >
      <div
        className="flex items-center justify-between border-b px-3 py-1.5 text-[11px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        <span className="font-medium">{t('chat.atHint')}</span>
        <span>{t('chat.paletteNavHint')}</span>
      </div>
      <div className="max-h-[276px] overflow-y-auto p-1.5">
        {items.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('chat.noMatches')}
          </div>
        ) : (
          items.map((item, idx) => {
            const focused = idx === focusedIndex;
            return (
              <button
                key={item.key}
                type="button"
                role="option"
                aria-selected={focused}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(item);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs ${
                  focused ? '' : 'mo-hover'
                }`}
                style={{
                  backgroundColor: focused ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <ResourceTypeIcon item={item} />
                  <span className="shrink-0 font-medium">{item.name}</span>
                  <span className="truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {item.subtitle ?? item.relPath}
                  </span>
                </div>
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    color: 'var(--mo-fg-muted)',
                  }}
                >
                  {typeLabel(item.type)}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
