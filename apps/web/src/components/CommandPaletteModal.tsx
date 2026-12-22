import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  FileCode2,
  GitCompare,
  Keyboard,
  MessageSquare,
  MessagesSquare,
  Plus,
  Search,
  Share2,
  SunMoon,
  Terminal,
  Users,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { apiRequest } from '../lib/api';
import { fuzzyFindWorkspaceFiles, type WorkspaceFuzzyMatch } from '../lib/localRuntime';
import {
  formatCompactMatchCount,
  searchLocalSessions,
  splitHighlightSegments,
  type SessionSearchHit,
} from '../features/workspace/sessionSearch';
import type { NavSection } from '../lib/router';
import { useTheme } from '../theme';
import { getStoredWorkspaceRoot } from '../features/workspace/workspaceTypes';
import {
  normalizeBotProfile,
  type BotGroup,
  type RawBotProfile,
} from '../features/bots/companionTypes';
import {
  listAllCompanionDmThreads,
  listAllLearningReceipts,
  type CompanionDmThread,
  type CompanionLearningReceipt,
} from '../features/bots/companionUxStore';
import type { SidebarBotSummary } from './UnifiedSidebar';

interface CompanionMemorySearchRow {
  id: string;
  category?: string;
  content: string;
  botId?: string | null;
}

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
  snippet?: string | null;
  matchCount?: number;
  icon: typeof Search;
  onSelect: () => void;
  onAttach?: () => void;
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const segs = splitHighlightSegments(text, query);
  return (
    <>
      {segs.map((seg, i) =>
        seg.match ? (
          <mark
            key={i}
            className="rounded-sm bg-amber-400/25 px-0.5 font-semibold text-amber-500"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </>
  );
}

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
  onSelectSection: (section: NavSection, sessionId?: string | null, queryStr?: string) => void;
  onNewChat?: () => void;
  onStartCompanionChat?: (bot: SidebarBotSummary) => void;
}) {
  const { t } = useI18n();
  const { resolvedAppearance, setThemeId } = useTheme();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<PaletteScope>('all');
  const [sessions, setSessions] = useState<SessionRow['session'][]>([]);
  const [sessionHits, setSessionHits] = useState<SessionSearchHit[]>([]);
  const [searchingSessions, setSearchingSessions] = useState(false);
  const [bots, setBots] = useState<SidebarBotSummary[]>([]);
  const [botGroups, setBotGroups] = useState<BotGroup[]>([]);
  const [dmThreads, setDmThreads] = useState<CompanionDmThread[]>([]);
  const [learningReceipts, setLearningReceipts] = useState<CompanionLearningReceipt[]>([]);
  const [memoryItems, setMemoryItems] = useState<CompanionMemorySearchRow[]>([]);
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
    setSessionHits([]);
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
    apiRequest<BotGroup[]>('/api/v1/bot-groups')
      .then((items) => setBotGroups(Array.isArray(items) ? items : []))
      .catch(() => {
        setBotGroups([]);
      });
    apiRequest<CompanionMemorySearchRow[]>('/api/v1/memory')
      .then((items) => setMemoryItems(Array.isArray(items) ? items : []))
      .catch(() => {
        setMemoryItems([]);
      });
    setDmThreads(listAllCompanionDmThreads());
    setLearningReceipts(listAllLearningReceipts());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed && scope !== 'files') {
      setFileMatches([]);
      setSearchingFiles(false);
      return;
    }
    const root = getStoredWorkspaceRoot();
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

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2 || (scope !== 'all' && scope !== 'sessions')) {
      setSessionHits([]);
      setSearchingSessions(false);
      return;
    }
    const controller = new AbortController();
    setSearchingSessions(true);
    const timer = window.setTimeout(() => {
      searchLocalSessions(trimmed, scope === 'sessions' ? 20 : 8, controller.signal)
        .then((hits) => {
          if (!controller.signal.aborted) setSessionHits(hits);
        })
        .catch(() => {
          if (!controller.signal.aborted) setSessionHits([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchingSessions(false);
        });
    }, 120);
    return () => {
      controller.abort();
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
          key: 'action:find-in-chat',
          group: 'actions',
          label: t('cmd.findInChat'),
          sublabel: '⌘F / Ctrl+F',
          icon: Search,
          onSelect: () => {
            onClose();
            setTimeout(() => window.dispatchEvent(new CustomEvent('mateone:open-chat-find')), 0);
          },
        },
        {
          key: 'action:share-select',
          group: 'actions',
          label: t('shareSelect.cmdLabel'),
          sublabel: 'Markdown / PNG',
          icon: Share2,
          onSelect: () => {
            onClose();
            setTimeout(() => window.dispatchEvent(new CustomEvent('mateone:toggle-share-select')), 0);
          },
        },
        {
          key: 'action:open-shortcuts',
          group: 'actions',
          label: t('cmd.openShortcuts'),
          sublabel: '⌘/ / Ctrl+/',
          icon: Keyboard,
          onSelect: () => {
            onClose();
            setTimeout(() => window.dispatchEvent(new CustomEvent('mateone:open-shortcuts')), 0);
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
      const botById = new Map(bots.map((b) => [b.id, b]));
      for (const b of bots) {
        const norm = normalizeBotProfile(b as unknown as RawBotProfile);
        const hay = `${b.name} ${b.defaultHarness} ${b.defaultModel ?? ''} ${b.rolePrompt ?? ''} ${norm.avatar.linkedWorkspace ?? ''} ${norm.skills.join(' ')}`.toLowerCase();
        if (!q || hay.includes(q)) {
          out.push({
            key: `bot:${b.id}`,
            group: 'companions',
            label: b.name,
            sublabel: b.defaultModel ? `${b.defaultHarness} · ${b.defaultModel}` : b.defaultHarness,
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
      for (const g of botGroups) {
        const gHay = `${g.name} ${g.description ?? ''}`.toLowerCase();
        if (!q || gHay.includes(q)) {
          out.push({
            key: `group:${g.id}`,
            group: 'companions',
            label: g.name,
            sublabel: t('companionUx3.search.groupBadge'),
            snippet: g.description ?? null,
            icon: Users,
            onSelect: () => {
              onSelectSection('bots', null, `tab=groups&group=${encodeURIComponent(g.id)}`);
              onClose();
            },
          });
        }
      }
      if (q || scope === 'companions') {
        const threadLimit = scope === 'companions' ? 10 : 5;
        let tAdded = 0;
        for (const th of dmThreads) {
          if (tAdded >= threadLimit) break;
          const owner = botById.get(th.botId);
          const ownerName = owner?.name ?? '';
          const thHay = `${ownerName} ${th.title}`.toLowerCase();
          if (!q || thHay.includes(q)) {
            tAdded += 1;
            out.push({
              key: `dmThread:${th.sessionId}`,
              group: 'companions',
              label: ownerName ? `${ownerName} · ${th.title}` : th.title,
              sublabel: t('companionUx3.search.threadBadge'),
              icon: MessagesSquare,
              onSelect: () => {
                onSelectSection('chat', th.sessionId);
                onClose();
              },
            });
          }
        }
        const memLimit = scope === 'companions' ? 10 : 5;
        let mAdded = 0;
        const seenMemIds = new Set<string>();
        for (const r of learningReceipts) {
          if (mAdded >= memLimit) break;
          const owner = botById.get(r.botId);
          const ownerName = owner?.name ?? '';
          const rHay = `${ownerName} ${r.summary} ${r.content} ${r.category}`.toLowerCase();
          if (q && rHay.includes(q)) {
            mAdded += 1;
            seenMemIds.add(r.memoryId);
            out.push({
              key: `mem:${r.id}`,
              group: 'companions',
              label: ownerName ? `${ownerName} · ${r.summary}` : r.summary,
              sublabel: t('companionUx3.search.memoryBadge'),
              snippet: r.content,
              icon: Brain,
              onSelect: () => {
                if (owner && onStartCompanionChat) {
                  onStartCompanionChat(owner);
                } else {
                  onSelectSection('memory');
                }
                onClose();
              },
            });
          }
        }
        if (q) {
          for (const mi of memoryItems) {
            if (mAdded >= memLimit) break;
            if (seenMemIds.has(mi.id)) continue;
            const owner = mi.botId ? botById.get(mi.botId) : undefined;
            const ownerName = owner?.name ?? '';
            const mHay = `${ownerName} ${mi.category ?? ''} ${mi.content}`.toLowerCase();
            if (mHay.includes(q)) {
              mAdded += 1;
              out.push({
                key: `mem:${mi.id}`,
                group: 'companions',
                label: ownerName ? `${ownerName} · ${mi.content.slice(0, 48)}` : mi.content.slice(0, 48),
                sublabel: t('companionUx3.search.memoryBadge'),
                snippet: mi.content,
                icon: Brain,
                onSelect: () => {
                  if (owner && onStartCompanionChat) {
                    onStartCompanionChat(owner);
                  } else {
                    onSelectSection('memory');
                  }
                  onClose();
                },
              });
            }
          }
        }
      }
    }

    if (scope === 'all' || scope === 'sessions') {
      const limit = scope === 'sessions' ? 24 : 8;
      let added = 0;
      const seenSessionIds = new Set<string>();
      for (const hit of sessionHits) {
        if (added >= limit) break;
        seenSessionIds.add(hit.sessionId);
        added += 1;
        out.push({
          key: `session:${hit.sessionId}`,
          group: 'sessions',
          label: hit.title,
          sublabel: hit.harnessKind,
          snippet: hit.snippet ?? null,
          matchCount: hit.matchCount,
          icon: MessageSquare,
          onSelect: () => {
            onSelectSection('chat', hit.sessionId);
            onClose();
          },
        });
      }
      for (const s of sessions) {
        if (added >= limit) break;
        if (seenSessionIds.has(s.id)) continue;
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
    botGroups,
    bots,
    dmThreads,
    fileMatches,
    learningReceipts,
    memoryItems,
    navItems,
    onClose,
    onNewChat,
    onSelectSection,
    onStartCompanionChat,
    query,
    resolvedAppearance,
    scope,
    sessionHits,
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
        role="dialog"
        aria-modal="true"
        aria-label={t('cmd.placeholder')}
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
          {(searchingFiles || searchingSessions) && entries.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {searchingSessions ? t('cmd.searchingSessions') : t('cmd.searchingFiles')}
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
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex min-w-0 items-center gap-2">
                        <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                        <span className="truncate font-medium">
                          <HighlightedText text={entry.label} query={query} />
                        </span>
                      </span>
                      {entry.snippet && (
                        <span
                          className="truncate pl-5 text-[11px]"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          <HighlightedText text={entry.snippet} query={query} />
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {typeof entry.matchCount === 'number' && entry.matchCount > 0 && (
                        <span
                          data-testid={`cmd-match-count-${entry.key}`}
                          className="rounded-full px-1.5 py-0.5 font-mono text-[10px]"
                          style={{
                            backgroundColor: 'var(--mo-bg-elevated)',
                            color: 'var(--mo-fg-secondary)',
                          }}
                        >
                          {t('cmd.sessionMatches', {
                            count: formatCompactMatchCount(entry.matchCount),
                          })}
                        </span>
                      )}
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
