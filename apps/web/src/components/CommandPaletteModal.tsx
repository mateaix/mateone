import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare, Plus, Search, SunMoon } from 'lucide-react';
import { useI18n } from '../i18n';
import { apiRequest } from '../lib/api';
import { useTheme } from '../theme';
import type { NavSection } from '../lib/router';

interface SessionRow {
  session: {
    id: string;
    title: string;
    harnessKind: string;
    updatedAt: number;
  };
}

interface InboxGrouped {
  inbox?: SessionRow[];
  working?: SessionRow[];
  snoozed?: SessionRow[];
  archived?: SessionRow[];
}

export interface PaletteNavItem {
  id: NavSection;
  label: string;
  icon: typeof Search;
}

interface FlatPaletteEntry {
  key: string;
  group: 'actions' | 'sessions' | 'pages';
  label: string;
  sublabel?: string;
  icon: typeof Search;
  onSelect: () => void;
}

export function CommandPaletteModal({
  open,
  onClose,
  navItems,
  onSelectSection,
  onNewChat,
}: {
  open: boolean;
  onClose: () => void;
  navItems: PaletteNavItem[];
  onSelectSection: (section: NavSection, sessionId?: string | null) => void;
  onNewChat?: () => void;
}) {
  const { t } = useI18n();
  const { resolvedAppearance, setThemeId } = useTheme();
  const [query, setQuery] = useState('');
  const [sessions, setSessions] = useState<SessionRow['session'][]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 0);
    apiRequest<InboxGrouped>('/api/v1/sessions/inbox')
      .then((grouped) => {
        const all = [
          ...(grouped.inbox ?? []),
          ...(grouped.working ?? []),
          ...(grouped.snoozed ?? []),
          ...(grouped.archived ?? []),
        ]
          .map((r) => r.session)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, 12);
        setSessions(all);
      })
      .catch(() => {
        // tolerate backend unreachable
      });
  }, [open]);

  const entries = useMemo<FlatPaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: FlatPaletteEntry[] = [];

    const actions: FlatPaletteEntry[] = [
      {
        key: 'action:new-chat',
        group: 'actions',
        label: t('cmd.newChat'),
        sublabel: '/chat',
        icon: Plus,
        onSelect: () => {
          onNewChat?.();
          onSelectSection('chat', null);
          onClose();
        },
      },
      {
        key: 'action:toggle-theme',
        group: 'actions',
        label: t('cmd.toggleTheme'),
        sublabel: resolvedAppearance === 'light' ? 'Dark' : 'Light',
        icon: SunMoon,
        onSelect: () => {
          setThemeId(resolvedAppearance === 'light' ? 'mateone-dark' : 'mateone-light');
          onClose();
        },
      },
    ];

    for (const a of actions) {
      if (!q || a.label.toLowerCase().includes(q)) {
        out.push(a);
      }
    }

    for (const s of sessions) {
      if (!q || s.title.toLowerCase().includes(q) || s.harnessKind.toLowerCase().includes(q)) {
        out.push({
          key: `session:${s.id}`,
          group: 'sessions',
          label: s.title,
          sublabel: s.harnessKind,
          icon: MessageSquare,
          onSelect: () => {
            onSelectSection('chat', s.id);
            onClose();
          },
        });
      }
    }

    for (const n of navItems) {
      if (!q || n.label.toLowerCase().includes(q) || n.id.toLowerCase().includes(q)) {
        out.push({
          key: `page:${n.id}`,
          group: 'pages',
          label: n.label,
          sublabel: `/${n.id}`,
          icon: n.icon,
          onSelect: () => {
            onSelectSection(n.id);
            onClose();
          },
        });
      }
    }

    return out;
  }, [navItems, onClose, onNewChat, onSelectSection, query, resolvedAppearance, sessions, setThemeId, t]);

  useEffect(() => {
    if (activeIndex >= entries.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, entries.length]);

  if (!open) return null;

  const groupLabels: Record<FlatPaletteEntry['group'], string> = {
    actions: t('cmd.groupActions'),
    sessions: t('cmd.groupSessions'),
    pages: t('cmd.groupPages'),
  };

  let lastGroup: FlatPaletteEntry['group'] | null = null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-20 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-composer-bg)',
          borderColor: 'var(--mo-composer-border)',
          color: 'var(--mo-fg-primary)',
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((prev) => (entries.length ? (prev + 1) % entries.length : 0));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((prev) => (entries.length ? (prev - 1 + entries.length) % entries.length : 0));
          } else if (e.key === 'Enter' && entries[activeIndex]) {
            e.preventDefault();
            entries[activeIndex].onSelect();
          }
        }}
      >
        <div
          className="flex items-center gap-2.5 border-b px-3.5 py-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder={t('cmd.placeholder')}
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: 'var(--mo-fg-primary)' }}
          />
          <kbd
            className="rounded border px-1.5 py-0.5 text-[10px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
          >
            Esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {entries.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('cmd.noResults')}
            </div>
          ) : (
            entries.map((entry, idx) => {
              const showHeader = entry.group !== lastGroup;
              lastGroup = entry.group;
              const Icon = entry.icon;
              const selected = idx === activeIndex;
              return (
                <div key={entry.key}>
                  {showHeader && (
                    <div
                      className="px-2.5 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wider"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      {groupLabels[entry.group]}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={entry.onSelect}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors"
                    style={{
                      backgroundColor: selected ? 'var(--mo-bg-hover)' : 'transparent',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                      <span className="truncate font-medium">{entry.label}</span>
                    </span>
                    {entry.sublabel && (
                      <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {entry.sublabel}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
