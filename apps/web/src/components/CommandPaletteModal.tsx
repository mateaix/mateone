import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  FileCode2,
  GitCompare,
  MessageSquare,
  Plus,
  Search,
  SunMoon,
  Terminal,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { apiRequest } from '../lib/api';
import { fuzzyFindWorkspaceFiles, type WorkspaceFuzzyMatch } from '../lib/localRuntime';
import type { NavSection } from '../lib/router';
import { useTheme } from '../theme';
import type { SidebarBotSummary } from './UnifiedSidebar';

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

type PaletteScope = 'all' | 'files' | 'sessions' | 'companions' | 'pages';

interface FlatPaletteEntry {
  key: string;
  group: 'files' | 'actions' | 'sessions' | 'companions' | 'pages';
  label: string;
  sublabel?: string;
  icon: typeof Search;
  onSelect: () => void;
  onAttach?: () => void;
}

const WORKSPACE_ROOT_STORAGE_KEY = 'mateone.workspace.root';
const SCOPES: PaletteScope[] = ['all', 'files', 'sessions', 'companions', 'pages'];

function dispatchQuickOpenFile(path: string, mode: 'open' | 'attach') {
  const detail = { path, mode };
  const w = window as unknown as {
    __mateonePendingQuickOpen?: { path: string; mode: 'open' | 'attach' };
  };
  w.__mateonePendingQuickOpen = detail;
  window.dispatchEvent(new CustomEvent('mateone:quick-open-file', { detail }));
}

function dispatchOpenInspectorTab(tab: 'files' | 'diff' | 'terminal' | 'monitor') {
  const w = window as unknown as {
    __mateonePendingInspectorTab?: 'files' | 'diff' | 'terminal' | 'monitor';
  };
  w.__mateonePendingInspectorTab = tab;
  window.dispatchEvent(new CustomEvent('mateone:open-inspector-tab', { detail: { tab } }));
}

export function CommandPaletteModal({
  open,
  onClose,
  navItems,
  onSelectSection,
  onNewChat,
  onStartCompanionChat,
}: {
  open: boolean;
  onClose: () => void;
  navItems: PaletteNavItem[];
  onSelectSection: (section: NavSection, sessionId?: string | null) => void;
  onNewChat?: () => void;
  onStartCompanionChat?: (bot: SidebarBotSummary) => void;
}) {
  const { t } = useI18n();
  const { resolvedAppearance, setThemeId } = useTheme();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<PaletteScope>('all');
  const [sessions, setSessions] = useState<SessionRow['session'][]>([]);
  const [bots, setBots] = useState<SidebarBotSummary[]>([]);
  const [fileMatches, setFileMatches] = useState<WorkspaceFuzzyMatch[]>([]);
  const [searchingFiles, setSearchingFiles] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onWinKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onWinKeyDown, true);
    return () => window.removeEventListener('keydown', onWinKeyDown, true);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setScope('all');
    setFileMatches([]);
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
          .slice(0, 30);
        setSessions(all);
      })
      .catch(() => {
        // tolerate backend unreachable
      });
    apiRequest<SidebarBotSummary[]>('/api/v1/bots')
      .then((items) => setBots(Array.isArray(items) ? items : []))
      .catch(() => {
        // tolerate backend unreachable
      });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed && scope !== 'files') {
      setFileMatches([]);
      setSearchingFiles(false);
      return;
    }
    const root =
      (typeof window !== 'undefined' ? window.localStorage.getItem(WORKSPACE_ROOT_STORAGE_KEY) : null)?.trim() ||
      '/Users/mate/Codes/mate/mateone';
    let cancelled = false;
    setSearchingFiles(true);
    const timer = window.setTimeout(() => {
      fuzzyFindWorkspaceFiles(root, trimmed, 14)
        .then((res) => {
          if (!cancelled) setFileMatches(res);
        })
        .catch(() => {
          if (!cancelled) setFileMatches([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingFiles(false);
        });
    }, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, scope]);

  const entries = useMemo<FlatPaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: FlatPaletteEntry[] = [];

    if (scope === 'all' || scope === 'files') {
      for (const fm of fileMatches) {
        const slashIdx = fm.relativePath.lastIndexOf('/');
        const dirHint = slashIdx > 0 ? fm.relativePath.slice(0, slashIdx) : '';
        out.push({
          key: `file:${fm.relativePath}`,
          group: 'files',
          label: slashIdx >= 0 ? fm.relativePath.slice(slashIdx + 1) : fm.relativePath,
          sublabel: dirHint || fm.relativePath,
          icon: FileCode2,
          onSelect: () => {
            onSelectSection('chat');
            dispatchQuickOpenFile(fm.relativePath, 'open');
            onClose();
          },
          onAttach: () => {
            onSelectSection('chat');
            dispatchQuickOpenFile(fm.relativePath, 'attach');
            onClose();
          },
        });
      }
    }

    if (scope === 'all') {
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
          key: 'action:open-diff',
          group: 'actions',
          label: t('cmd.openDiff'),
          sublabel: 'Git Diff',
          icon: GitCompare,
          onSelect: () => {
            onSelectSection('chat');
            dispatchOpenInspectorTab('diff');
            onClose();
          },
        },
        {
          key: 'action:open-terminal',
          group: 'actions',
          label: t('cmd.openTerminal'),
          sublabel: 'Terminal',
          icon: Terminal,
          onSelect: () => {
            onSelectSection('chat');
            dispatchOpenInspectorTab('terminal');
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
    }

    if (scope === 'all' || scope === 'companions') {
      for (const b of bots) {
        if (
          !q ||
          b.name.toLowerCase().includes(q) ||
          b.defaultHarness.toLowerCase().includes(q) ||
          (b.rolePrompt ?? '').toLowerCase().includes(q)
        ) {
          out.push({
            key: `bot:${b.id}`,
            group: 'companions',
            label: b.name,
            sublabel: b.defaultHarness,
            icon: Bot,
            onSelect: () => {
              if (onStartCompanionChat) {
                onStartCompanionChat(b);
              } else {
                onSelectSection('bots');
              }
              onClose();
            },
          });
        }
      }
    }

    if (scope === 'all' || scope === 'sessions') {
      const limit = scope === 'sessions' ? 24 : 8;
      let added = 0;
      for (const s of sessions) {
        if (added >= limit) break;
        if (!q || s.title.toLowerCase().includes(q) || s.harnessKind.toLowerCase().includes(q)) {
          added += 1;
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
    }

    if (scope === 'all' || scope === 'pages') {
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
    }

    return out;
  }, [
    bots,
    fileMatches,
    navItems,
    onClose,
    onNewChat,
    onSelectSection,
    onStartCompanionChat,
    query,
    resolvedAppearance,
    scope,
    sessions,
    setThemeId,
    t,
  ]);

  useEffect(() => {
    if (activeIndex >= entries.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, entries.length]);

  if (!open) return null;

  const scopeLabels: Record<PaletteScope, string> = {
    all: t('cmd.scopeAll'),
    files: t('cmd.scopeFiles'),
    sessions: t('cmd.scopeSessions'),
    companions: t('cmd.scopeCompanions'),
    pages: t('cmd.scopePages'),
  };

  const groupLabels: Record<FlatPaletteEntry['group'], string> = {
    files: t('cmd.groupFiles'),
    actions: t('cmd.groupActions'),
    companions: t('cmd.groupCompanions'),
    sessions: t('cmd.groupSessions'),
    pages: t('cmd.groupPages'),
  };

  let lastGroup: FlatPaletteEntry['group'] | null = null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-16 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="command-palette-modal"
        className="w-full max-w-xl overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-composer-bg)',
          borderColor: 'var(--mo-composer-border)',
          color: 'var(--mo-fg-primary)',
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'Tab') {
            e.preventDefault();
            const idx = SCOPES.indexOf(scope);
            const next = SCOPES[(idx + (e.shiftKey ? -1 + SCOPES.length : 1)) % SCOPES.length];
            setScope(next);
            setActiveIndex(0);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((prev) => (entries.length ? (prev + 1) % entries.length : 0));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((prev) => (entries.length ? (prev - 1 + entries.length) % entries.length : 0));
          } else if (e.key === 'Enter' && entries[activeIndex]) {
            e.preventDefault();
            const current = entries[activeIndex];
            if (e.shiftKey && current.onAttach) {
              current.onAttach();
            } else {
              current.onSelect();
            }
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
            data-testid="command-palette-input"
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

        <div
          className="flex flex-wrap items-center gap-1 border-b px-3 py-1.5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {SCOPES.map((sc) => {
            const active = scope === sc;
            return (
              <button
                key={sc}
                type="button"
                data-testid={`cmd-scope-${sc}`}
                onClick={() => {
                  setScope(sc);
                  setActiveIndex(0);
                  inputRef.current?.focus();
                }}
                className="mo-hover cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--mo-send-bg)' : 'transparent',
                  color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
                }}
              >
                {scopeLabels[sc]}
              </button>
            );
          })}
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {searchingFiles && entries.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('cmd.searchingFiles')}
            </div>
          ) : entries.length === 0 ? (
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
                  <div
                    role="button"
                    tabIndex={-1}
                    data-testid={`cmd-entry-${entry.key}`}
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
                    <span className="flex shrink-0 items-center gap-1.5">
                      {entry.sublabel && (
                        <span className="max-w-44 truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {entry.sublabel}
                        </span>
                      )}
                      {entry.onAttach && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            entry.onAttach?.();
                          }}
                          className="mo-hover rounded border px-1.5 py-0.5 font-mono text-[10px]"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-secondary)',
                          }}
                        >
                          {t('cmd.attachFile')}
                        </button>
                      )}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div
          className="flex items-center justify-between border-t px-3.5 py-1.5 text-[10px]"
          style={{
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          <span>{t('cmd.hintTabScope')}</span>
          <span>{t('cmd.hintShiftAttach')}</span>
        </div>
      </div>
    </div>
  );
}
