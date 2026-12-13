import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignJustify,
  Archive,
  ArrowLeft,
  Bot,
  Brain,
  Check,
  ChevronDown,
  CirclePlus,
  Clock,
  Cpu,
  Ellipsis,
  EllipsisVertical,
  GitFork,
  GitPullRequest,
  Inbox,
  Laptop,
  LayoutList,
  Link2,
  LogOut,
  MessageSquare,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Plug,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Target,
  Timer,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { apiRequest, resolveApiUrl, type AccountProfile, type LocaleCode } from '../lib/api';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  CONNECTION_CHANGED_EVENT,
  getConnectionConfig,
  type ExecutionMode,
} from '../lib/connection';
import { isSettingsSection, sectionToPath, type NavSection } from '../lib/router';
import { normalizeBotProfile, resolveCompanionColorPreset } from '../features/bots/companionTypes';

export interface SidebarBotSummary {
  id: string;
  name: string;
  rolePrompt: string | null;
  systemInstructions?: string | null;
  systemPrompt?: string | null;
  defaultHarness: string;
  defaultModel: string | null;
  avatarEmoji?: string | null;
  avatarJson?: string | null;
  skillsJson?: string | null;
  toolsJson?: string | null;
  updatedAt: number;
}

interface SidebarAgentSession {
  id: string;
  title: string;
  harnessKind: string;
  modelId: string | null;
  workingDir: string | null;
  status: string;
  updatedAt: number;
}

interface SidebarSessionView {
  session: SidebarAgentSession;
  inboxSection: string;
  priorityRank: number;
}

interface SidebarInboxGrouped {
  inbox: SidebarSessionView[];
  working: SidebarSessionView[];
  snoozed: SidebarSessionView[];
  archived: SidebarSessionView[];
}

type TaskFilter = 'all' | 'inbox' | 'working' | 'snoozed' | 'archived';
type SidebarDensity = 'compact' | 'detailed';

const PINNED_STORAGE_KEY = 'mateone.pinnedSessions';
const DENSITY_STORAGE_KEY = 'mateone.sidebarDensity';

function readPinnedSessionIds(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function writePinnedSessionIds(ids: string[]): void {
  try {
    localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage limits
  }
}

function readSidebarDensity(): SidebarDensity {
  try {
    return localStorage.getItem(DENSITY_STORAGE_KEY) === 'detailed' ? 'detailed' : 'compact';
  } catch {
    return 'compact';
  }
}

const MORE_MENU_SECTIONS: NavSection[] = ['inbox', 'goals', 'orca', 'prs', 'workflows'];

function formatRelativeTime(timestampMs: number, locale: LocaleCode): string {
  const isZh = locale === 'zh-CN';
  const isKo = locale === 'ko';
  if (!timestampMs || timestampMs <= 0) return isZh ? '刚刚' : isKo ? '방금' : 'now';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return isZh ? '刚刚' : isKo ? '방금' : 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return isZh ? `${diffMin} 分钟` : isKo ? `${diffMin}분` : `${diffMin}m`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return isZh ? `${diffHours} 小时` : isKo ? `${diffHours}시간` : `${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return isZh ? `${diffDays} 天` : isKo ? `${diffDays}일` : `${diffDays}d`;
  const diffMonths = Math.floor(diffDays / 30);
  return isZh ? `${diffMonths} 个月` : isKo ? `${diffMonths}개월` : `${diffMonths}mo`;
}

function localizedText(locale: LocaleCode, en: string, zh: string, ko: string): string {
  if (locale === 'zh-CN') return zh;
  if (locale === 'ko') return ko;
  return en;
}

export interface UnifiedSidebarProps {
  profile: AccountProfile;
  activeSection: NavSection;
  activeSessionId: string | null;
  sessionsRefreshKey: number;
  onSessionsMutated: () => void;
  onSelectSection: (section: NavSection, sessionId?: string | null) => void;
  onNewChat: () => void;
  onQuickCreateTask?: () => void;
  onStartCompanionChat: (bot: SidebarBotSummary) => void;
  onOpenCommandPalette: () => void;
  onExitSettings: () => void;
  onCollapseDesktop?: () => void;
  onCloseMobile?: () => void;
  onSignOut: () => void;
}

export function UnifiedSidebar({
  profile,
  activeSection,
  activeSessionId,
  sessionsRefreshKey,
  onSessionsMutated,
  onSelectSection,
  onNewChat,
  onQuickCreateTask,
  onStartCompanionChat,
  onOpenCommandPalette,
  onExitSettings,
  onCollapseDesktop,
  onCloseMobile,
  onSignOut,
}: UnifiedSidebarProps) {
  const { t, locale } = useI18n();
  const lx = useCallback(
    (en: string, zh: string, ko: string) => localizedText(locale, en, zh, ko),
    [locale],
  );
  const inSettingsMode = isSettingsSection(activeSection);

  const [bots, setBots] = useState<SidebarBotSummary[]>([]);
  const [groupedSessions, setGroupedSessions] = useState<SidebarInboxGrouped>({
    inbox: [],
    working: [],
    snoozed: [],
    archived: [],
  });
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsQuery, setSettingsQuery] = useState('');
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [connMode, setConnMode] = useState<ExecutionMode>(() => getConnectionConfig().mode);
  const [walletBalanceMicros, setWalletBalanceMicros] = useState<number | null>(null);
  const [walletPlanTier, setWalletPlanTier] = useState<string>('starter');
  const [sidebarDensity, setSidebarDensity] = useState<SidebarDensity>(() => readSidebarDensity());
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => readPinnedSessionIds());
  const [inlineSearchOpen, setInlineSearchOpen] = useState(false);
  const [inlineSearchQuery, setInlineSearchQuery] = useState('');
  const [taskMenu, setTaskMenu] = useState<{
    item: SidebarSessionView;
    x: number;
    y: number;
  } | null>(null);
  const [copiedShareId, setCopiedShareId] = useState<string | null>(null);

  const inlineSearchInputRef = useRef<HTMLInputElement | null>(null);
  const taskMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncConn = () => setConnMode(getConnectionConfig().mode);
    window.addEventListener(CONNECTION_CHANGED_EVENT, syncConn);
    window.addEventListener('storage', syncConn);
    return () => {
      window.removeEventListener(CONNECTION_CHANGED_EVENT, syncConn);
      window.removeEventListener('storage', syncConn);
    };
  }, []);

  const loadWalletBadge = useCallback(async () => {
    try {
      const w = await apiRequest<{ balanceUsdMicros: number; planTier: string }>('/api/v1/billing/wallet');
      setWalletBalanceMicros(w.balanceUsdMicros);
      setWalletPlanTier(w.planTier || 'starter');
    } catch {
      // ignore if offline
    }
  }, []);

  useEffect(() => {
    void loadWalletBadge();
    const onWalletUpdate = () => void loadWalletBadge();
    window.addEventListener('mateone:wallet-updated', onWalletUpdate);
    return () => window.removeEventListener('mateone:wallet-updated', onWalletUpdate);
  }, [loadWalletBadge]);

  const morePopoverRef = useRef<HTMLDivElement | null>(null);
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);

  const loadSidebarData = useCallback(async () => {
    const [grouped, botList] = await Promise.all([
      apiRequest<SidebarInboxGrouped>('/api/v1/sessions/inbox').catch(
        () => ({ inbox: [], working: [], snoozed: [], archived: [] }) as SidebarInboxGrouped,
      ),
      apiRequest<SidebarBotSummary[]>('/api/v1/bots').catch(() => [] as SidebarBotSummary[]),
    ]);
    setGroupedSessions({
      inbox: grouped.inbox ?? [],
      working: grouped.working ?? [],
      snoozed: grouped.snoozed ?? [],
      archived: grouped.archived ?? [],
    });
    setBots(botList ?? []);
  }, []);

  useEffect(() => {
    void loadSidebarData();
  }, [loadSidebarData, sessionsRefreshKey]);

  useEffect(() => {
    const syncLists = () => void loadSidebarData();
    window.addEventListener('mateone:bots-updated', syncLists);
    window.addEventListener('mateone:sessions-updated', syncLists);
    return () => {
      window.removeEventListener('mateone:bots-updated', syncLists);
      window.removeEventListener('mateone:sessions-updated', syncLists);
    };
  }, [loadSidebarData]);

  useEffect(() => {
    if (!moreOpen && !filterOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreOpen && morePopoverRef.current && !morePopoverRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
      if (filterOpen && filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
        setFilterOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen, filterOpen]);

  useEffect(() => {
    if (!taskMenu) return;
    const closeOnOutside = (e: MouseEvent) => {
      if (taskMenuRef.current && taskMenuRef.current.contains(e.target as Node)) return;
      setTaskMenu(null);
    };
    const closeOnKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTaskMenu(null);
    };
    const closeOnScroll = () => setTaskMenu(null);
    window.addEventListener('mousedown', closeOnOutside);
    window.addEventListener('keydown', closeOnKey);
    window.addEventListener('scroll', closeOnScroll, true);
    return () => {
      window.removeEventListener('mousedown', closeOnOutside);
      window.removeEventListener('keydown', closeOnKey);
      window.removeEventListener('scroll', closeOnScroll, true);
    };
  }, [taskMenu]);

  useEffect(() => {
    if (inlineSearchOpen) {
      setTimeout(() => inlineSearchInputRef.current?.focus(), 20);
    }
  }, [inlineSearchOpen]);

  const taskCounts: Record<TaskFilter, number> = useMemo(
    () => ({
      all:
        groupedSessions.inbox.length +
        groupedSessions.working.length +
        groupedSessions.snoozed.length +
        groupedSessions.archived.length,
      inbox: groupedSessions.inbox.length,
      working: groupedSessions.working.length,
      snoozed: groupedSessions.snoozed.length,
      archived: groupedSessions.archived.length,
    }),
    [groupedSessions],
  );

  const visibleSessions = useMemo(() => {
    const raw =
      taskFilter === 'all'
        ? [
            ...groupedSessions.inbox,
            ...groupedSessions.working,
            ...groupedSessions.snoozed,
            ...groupedSessions.archived,
          ]
        : taskFilter === 'inbox'
          ? groupedSessions.inbox
          : taskFilter === 'working'
            ? groupedSessions.working
            : taskFilter === 'snoozed'
              ? groupedSessions.snoozed
              : groupedSessions.archived;
    const sorted = [...raw].sort((a, b) => (b.session.updatedAt || 0) - (a.session.updatedAt || 0));
    const q = inlineSearchQuery.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((item) => {
      const s = item.session;
      return (
        s.title.toLowerCase().includes(q) ||
        (s.modelId ?? '').toLowerCase().includes(q) ||
        (s.harnessKind ?? '').toLowerCase().includes(q) ||
        (s.workingDir ?? '').toLowerCase().includes(q)
      );
    });
  }, [groupedSessions, taskFilter, inlineSearchQuery]);

  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const { pinnedSessions, regularSessions } = useMemo(() => {
    const pinned: SidebarSessionView[] = [];
    const regular: SidebarSessionView[] = [];
    for (const item of visibleSessions) {
      if (pinnedSet.has(item.session.id)) {
        pinned.push(item);
      } else {
        regular.push(item);
      }
    }
    return { pinnedSessions: pinned, regularSessions: regular };
  }, [visibleSessions, pinnedSet]);

  const togglePinSession = (sid: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(sid) ? prev.filter((id) => id !== sid) : [sid, ...prev];
      writePinnedSessionIds(next);
      return next;
    });
  };

  const toggleSidebarDensity = () => {
    setSidebarDensity((prev) => {
      const next: SidebarDensity = prev === 'compact' ? 'detailed' : 'compact';
      try {
        localStorage.setItem(DENSITY_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleCopyShareLink = async (sid: string) => {
    try {
      const share = await apiRequest<{ shareToken: string }>(`/api/v1/sessions/${sid}/shares`, {
        method: 'POST',
        body: JSON.stringify({ visibility: 'link' }),
      });
      const rel = resolveApiUrl(`/api/v1/shares/${share.shareToken}`);
      const fullUrl = rel.startsWith('http') ? rel : `${window.location.origin}${rel}`;
      await copyTextToClipboard(fullUrl);
      setCopiedShareId(sid);
      setTimeout(() => {
        setCopiedShareId((cur) => (cur === sid ? null : cur));
      }, 1500);
    } catch {
      // ignore share error cleanly
    }
  };

  const handleSnoozeSession = async (sid: string) => {
    try {
      await apiRequest(`/api/v1/sessions/${sid}/snooze`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await loadSidebarData();
      onSessionsMutated();
    } catch {
      // ignore quick snooze error
    }
  };

  const handleArchiveSession = async (sid: string, currentlyArchived: boolean) => {
    try {
      await apiRequest(`/api/v1/sessions/${sid}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archived: !currentlyArchived }),
      });
      await loadSidebarData();
      onSessionsMutated();
    } catch {
      // ignore quick archive error
    }
  };

  const handleRenameSession = async (sid: string, nextTitle: string) => {
    const trimmed = nextTitle.trim();
    setEditingSessionId(null);
    if (!trimmed) return;
    try {
      await apiRequest(`/api/v1/sessions/${sid}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: trimmed }),
      });
      await loadSidebarData();
      onSessionsMutated();
    } catch {
      // ignore inline rename failures cleanly
    }
  };

  const handleDeleteSession = async (sid: string) => {
    try {
      await apiRequest(`/api/v1/sessions/${sid}`, { method: 'DELETE' });
      if (activeSection === 'chat' && activeSessionId === sid) {
        onNewChat();
      }
      await loadSidebarData();
      onSessionsMutated();
    } catch {
      // ignore delete errors cleanly
    }
  };

  const filterLabels: Record<TaskFilter, string> = {
    all: t('sidebar.allTasks'),
    inbox: t('sidebar.filterInbox'),
    working: t('sidebar.filterWorking'),
    snoozed: lx('Snoozed', '稍后处理', '다시 알림'),
    archived: t('sidebar.filterArchived'),
  };

  const settingsItems: { id: NavSection; label: string; icon: typeof Settings }[] = useMemo(
    () => [
      { id: 'settings', label: t('sidebar.generalAppearance'), icon: SlidersHorizontal },
      { id: 'models', label: t('nav.models'), icon: Cpu },
      { id: 'im', label: t('sidebar.imBots'), icon: Bot },
      { id: 'devices', label: t('sidebar.remoteDevices'), icon: Laptop },
      { id: 'memory', label: t('nav.memory'), icon: Brain },
      { id: 'admin', label: t('nav.admin'), icon: Shield },
    ],
    [t],
  );

  const filteredSettingsItems = useMemo(() => {
    const q = settingsQuery.trim().toLowerCase();
    if (!q) return settingsItems;
    return settingsItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.id.toLowerCase().includes(q),
    );
  }, [settingsItems, settingsQuery]);

  const moreItems: { id: NavSection; label: string; icon: typeof Inbox }[] = [
    { id: 'inbox', label: t('nav.inbox'), icon: Inbox },
    { id: 'goals', label: t('nav.goals'), icon: Target },
    { id: 'orca', label: t('nav.orca'), icon: Users },
    { id: 'prs', label: t('nav.prs'), icon: GitPullRequest },
    { id: 'workflows', label: t('nav.workflows'), icon: GitFork },
  ];

  const isMoreSectionActive = MORE_MENU_SECTIONS.includes(activeSection);

  const navigateAndCloseMobile = (section: NavSection, sessionId?: string | null) => {
    onSelectSection(section, sessionId);
    onCloseMobile?.();
  };

  // ==================== MODE B: SETTINGS SIDEBAR ====================
  if (inSettingsMode) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-12 shrink-0 items-center justify-between px-3">
          <button
            type="button"
            onClick={() => {
              onExitSettings();
              onCloseMobile?.();
            }}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-2 rounded-full px-2.5 text-sm font-semibold"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>{t('sidebar.settingsTitle')}</span>
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="mo-hover rounded-lg p-1.5 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-3 pb-2.5">
          <div
            className="flex h-8 items-center gap-2 rounded-full border px-3"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
            <input
              value={settingsQuery}
              onChange={(e) => setSettingsQuery(e.target.value)}
              placeholder={t('sidebar.searchSettings')}
              className="w-full min-w-0 bg-transparent text-xs outline-none"
              style={{ color: 'var(--mo-fg-primary)' }}
            />
          </div>
        </div>

        <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 py-1">
          {filteredSettingsItems.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeSection;
            return (
              <a
                key={item.id}
                href={sectionToPath(item.id)}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    navigateAndCloseMobile(item.id);
                  }
                }}
                aria-current={active ? 'page' : undefined}
                className={`flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-[13px] font-medium transition-colors ${
                  active ? 'shadow-2xs' : 'mo-hover'
                }`}
                style={{
                  backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
                  color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                }}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </a>
            );
          })}
        </nav>

        <div
          className="shrink-0 border-t px-2.5 py-2.5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <button
            type="button"
            onClick={onSignOut}
            className="mo-hover flex h-8 w-full cursor-pointer items-center gap-2 rounded-full px-3 text-xs"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>{t('auth.signOut')}</span>
          </button>
        </div>
      </div>
    );
  }

  // ==================== MODE A: UNIFIED WORKSPACE SIDEBAR ====================
  const isNewTaskActive = activeSection === 'chat' && !activeSessionId;
  const avatarInitial = (profile.displayName || profile.username || 'M').slice(0, 1).toUpperCase();
  const displayName =
    profile.displayName === 'Local Mode' ? t('auth.localBadge') : profile.displayName || profile.username;

  const renderSessionRow = (item: SidebarSessionView, isPinned: boolean) => {
    const sid = item.session.id;
    const active = activeSection === 'chat' && activeSessionId === sid;
    const isEditing = editingSessionId === sid;
    const isMenuOpen = taskMenu?.item.session.id === sid;
    const subLabel =
      item.session.modelId ||
      (item.session.workingDir && item.session.workingDir !== '.'
        ? item.session.workingDir.split('/').pop()
        : null) ||
      item.session.harnessKind;
    const isCompact = sidebarDensity === 'compact';

    return (
      <div
        key={sid}
        onContextMenu={(e) => {
          if (isEditing) return;
          e.preventDefault();
          e.stopPropagation();
          setTaskMenu({ item, x: e.clientX, y: e.clientY });
        }}
        className={`group relative flex items-center transition-colors ${
          isCompact ? 'h-8 rounded-full pl-2.5 pr-1.5' : 'rounded-xl px-2.5 py-1.5'
        } ${active || isMenuOpen ? 'shadow-2xs' : 'mo-hover'}`}
        style={{
          backgroundColor: active || isMenuOpen ? 'var(--mo-composer-bg)' : 'transparent',
          boxShadow: active ? 'inset 0 0 0 1px var(--mo-border-default)' : undefined,
        }}
        title={`${item.session.title} · ${subLabel}`}
      >
        {isEditing ? (
          <input
            autoFocus
            value={editingTitle}
            onChange={(e) => setEditingTitle(e.target.value)}
            onBlur={() => void handleRenameSession(sid, editingTitle)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleRenameSession(sid, editingTitle);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditingSessionId(null);
              }
            }}
            className="h-6 w-full rounded border bg-transparent px-1.5 text-xs outline-none"
            style={{ borderColor: 'var(--mo-border-focus)', color: 'var(--mo-fg-primary)' }}
          />
        ) : (
          <>
            <button
              type="button"
              onClick={() => navigateAndCloseMobile('chat', sid)}
              onDoubleClick={() => {
                setEditingSessionId(sid);
                setEditingTitle(item.session.title);
              }}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
            >
              <span className="flex w-3.5 shrink-0 items-center justify-center">
                {isPinned ? (
                  <Pin className="h-3 w-3 opacity-75" style={{ color: 'var(--mo-fg-muted)' }} />
                ) : (
                  <MessageSquare className="h-3 w-3 opacity-60" style={{ color: 'var(--mo-fg-muted)' }} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div
                  className={`truncate text-[13px] ${active ? 'font-medium' : 'font-normal'}`}
                  style={{
                    color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                  }}
                >
                  {item.session.title}
                </div>
                {!isCompact && (
                  <div className="truncate text-[11px] leading-snug" style={{ color: 'var(--mo-fg-muted)' }}>
                    {subLabel}
                  </div>
                )}
              </div>
            </button>

            <div className="relative ml-1 flex h-6 shrink-0 items-center justify-end">
              <span
                className={`text-[11px] tabular-nums ${
                  isMenuOpen ? 'hidden' : 'group-hover:hidden group-focus-within:hidden'
                }`}
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {formatRelativeTime(item.session.updatedAt, locale)}
              </span>
              <div
                className={`items-center gap-0.5 ${
                  isMenuOpen ? 'flex' : 'hidden group-hover:flex group-focus-within:flex'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleArchiveSession(sid, item.session.status === 'archived');
                  }}
                  className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full"
                  style={{ color: 'var(--mo-fg-muted)' }}
                  aria-label={
                    item.session.status === 'archived'
                      ? lx('Restore', '恢复归档', '보관 복원')
                      : lx('Archive', '归档', '보관')
                  }
                  title={
                    item.session.status === 'archived'
                      ? lx('Restore', '恢复归档', '보관 복원')
                      : lx('Archive', '归档', '보관')
                  }
                >
                  {item.session.status === 'archived' ? (
                    <RotateCcw className="h-3 w-3" />
                  ) : (
                    <Archive className="h-3 w-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    setTaskMenu((cur) =>
                      cur?.item.session.id === sid
                        ? null
                        : { item, x: rect.left, y: rect.bottom + 4 },
                    );
                  }}
                  className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full"
                  style={{ color: 'var(--mo-fg-muted)' }}
                  aria-label={lx('Task actions', '更多任务操作', '작업 옵션')}
                  title={lx('Task actions', '更多任务操作', '작업 옵션')}
                >
                  <EllipsisVertical className="h-3 w-3" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col">
      {/* Compact Brand Header (48px aligned with main canvas header) */}
      <div className="flex h-12 shrink-0 items-center justify-between px-3">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile?.();
          }}
          className="flex min-w-0 cursor-pointer items-center gap-2 text-left"
        >
          <img src="/logo.svg" alt="" className="h-6 w-6 shrink-0" />
          <span className="truncate text-[13px] font-semibold tracking-tight">{t('app.title')}</span>
        </button>

        <div className="flex items-center gap-0.5">
          {onCollapseDesktop && (
            <button
              type="button"
              onClick={onCollapseDesktop}
              className="mo-hover hidden h-7 w-7 cursor-pointer items-center justify-center rounded-lg lg:inline-flex"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('sidebar.collapse')}
              aria-label={t('sidebar.collapse')}
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onCloseMobile}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg lg:hidden"
            style={{ color: 'var(--mo-fg-muted)' }}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Middle: Top 5 Pill Actions + Companions + Unified Conversations */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-2">
        {/* Top 5 Pill Actions */}
        <nav className="space-y-0.5" aria-label="Primary Navigation">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onCloseMobile?.();
            }}
            className={`flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-[13px] font-medium transition-colors ${
              isNewTaskActive ? 'shadow-2xs' : 'mo-hover'
            }`}
            style={{
              backgroundColor: isNewTaskActive ? 'var(--mo-composer-bg)' : 'transparent',
              color: isNewTaskActive ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
            }}
          >
            <CirclePlus className="h-4 w-4 shrink-0" />
            <span className="truncate">{t('nav.newTask')}</span>
          </button>

          <a
            href={sectionToPath('scheduler')}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                navigateAndCloseMobile('scheduler');
              }
            }}
            aria-current={activeSection === 'scheduler' ? 'page' : undefined}
            className={`flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-[13px] font-medium transition-colors ${
              activeSection === 'scheduler' ? 'shadow-2xs' : 'mo-hover'
            }`}
            style={{
              backgroundColor: activeSection === 'scheduler' ? 'var(--mo-composer-bg)' : 'transparent',
              color: activeSection === 'scheduler' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
            }}
          >
            <Timer className="h-4 w-4 shrink-0" />
            <span className="truncate">{t('nav.automations')}</span>
          </a>

          <a
            href={sectionToPath('skills')}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                navigateAndCloseMobile('skills');
              }
            }}
            aria-current={activeSection === 'skills' ? 'page' : undefined}
            className={`flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-[13px] font-medium transition-colors ${
              activeSection === 'skills' ? 'shadow-2xs' : 'mo-hover'
            }`}
            style={{
              backgroundColor: activeSection === 'skills' ? 'var(--mo-composer-bg)' : 'transparent',
              color: activeSection === 'skills' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
            }}
          >
            <Plug className="h-4 w-4 shrink-0" />
            <span className="truncate">{t('nav.plugins')}</span>
          </a>

          <button
            type="button"
            onClick={() => {
              onOpenCommandPalette();
              onCloseMobile?.();
            }}
            className="mo-hover flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-full px-3 text-left text-[13px] font-medium transition-colors"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <Search className="h-4 w-4 shrink-0" />
              <span className="truncate">{t('nav.search')}</span>
            </span>
            <kbd className="text-[10px] opacity-60">⌘K</kbd>
          </button>

          {/* More Popover Housing Power Workspaces */}
          <div className="relative" ref={morePopoverRef}>
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              className={`flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-full px-3 text-left text-[13px] font-medium transition-colors ${
                moreOpen || isMoreSectionActive ? 'shadow-2xs' : 'mo-hover'
              }`}
              style={{
                backgroundColor:
                  moreOpen || isMoreSectionActive ? 'var(--mo-composer-bg)' : 'transparent',
                color:
                  moreOpen || isMoreSectionActive ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
              }}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Ellipsis className="h-4 w-4 shrink-0" />
                <span className="truncate">{t('nav.more')}</span>
              </span>
              {isMoreSectionActive && (
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: 'var(--mo-fg-secondary)' }}
                />
              )}
            </button>

            {moreOpen && (
              <div className="mo-popover-panel absolute left-0 right-0 top-9 z-40 rounded-2xl p-1.5">
                {moreItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <a
                      key={item.id}
                      href={sectionToPath(item.id)}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                          e.preventDefault();
                          setMoreOpen(false);
                          navigateAndCloseMobile(item.id);
                        }
                      }}
                      className={`flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium ${
                        active ? '' : 'mo-hover'
                      }`}
                      style={{
                        backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                        color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </a>
                  );
                })}
                <div
                  className="my-1 border-t"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                />
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    navigateAndCloseMobile('models');
                  }}
                  className="mo-hover flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium"
                  style={{ color: 'var(--mo-fg-secondary)' }}
                >
                  <Cpu className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t('nav.models')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    navigateAndCloseMobile('settings');
                  }}
                  className="mo-hover flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium"
                  style={{ color: 'var(--mo-fg-secondary)' }}
                >
                  <Settings className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t('nav.settings')}</span>
                </button>
              </div>
            )}
          </div>
        </nav>

        {/* Companions Section (伙伴) */}
        <div className="mt-3">
          <div className="mb-0.5 flex items-center justify-between px-2.5">
            <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('sidebar.companions')}
            </span>
            <button
              type="button"
              onClick={() => navigateAndCloseMobile('bots')}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md text-xs"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('sidebar.manageCompanions')}
              aria-label={t('sidebar.manageCompanions')}
            >
              +
            </button>
          </div>

          <div className="space-y-0.5">
            {bots.length > 0 ? (
              <>
                {bots.slice(0, 5).map((bot) => {
                  const norm = normalizeBotProfile(bot);
                  const preset = resolveCompanionColorPreset(norm.avatar.color);
                  return (
                    <button
                      key={bot.id}
                      type="button"
                      onClick={() => {
                        onStartCompanionChat(bot);
                        onCloseMobile?.();
                      }}
                      className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-full px-2.5 py-1 text-left transition-colors"
                    >
                      <div
                        className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                        style={{ backgroundColor: preset.bg, color: preset.fg }}
                      >
                        {norm.avatar.emoji || bot.name.slice(0, 1).toUpperCase()}
                        {norm.avatar.status === 'paused' && (
                          <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-amber-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className="truncate text-[13px] font-medium"
                            style={{ color: 'var(--mo-fg-primary)' }}
                          >
                            {bot.name}
                          </span>
                          <span className="shrink-0 text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                            {formatRelativeTime(bot.updatedAt, locale)}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => navigateAndCloseMobile('bots')}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between rounded-full px-2.5 py-1 text-[11px]"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  <span>{lx('Manage companions', '管理伙伴 / 对话招聘', '컴패니언 관리 / 대화 채용')}</span>
                  <span className="tabular-nums">{bots.length}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => navigateAndCloseMobile('bots')}
                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                  activeSection === 'bots' ? 'shadow-2xs' : 'mo-hover'
                }`}
                style={{
                  backgroundColor: activeSection === 'bots' ? 'var(--mo-composer-bg)' : 'transparent',
                }}
              >
                <img src="/logo.svg" alt="" className="h-7 w-7 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    MateOne
                  </div>
                  <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('sidebar.manageCompanions')}
                  </div>
                </div>
              </button>
            )}
          </div>
        </div>

        {/* All Tasks Filter + Unified Conversations List */}
        <div className="mt-3 flex min-h-0 flex-1 flex-col">
          <div className="relative flex items-center justify-between px-2" ref={filterPopoverRef}>
            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-1.5 text-xs font-medium"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              <span>{filterLabels[taskFilter]}</span>
              <span className="text-[10px] opacity-65 tabular-nums">{taskCounts[taskFilter]}</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => {
                  if (inlineSearchOpen) {
                    setInlineSearchQuery('');
                    setInlineSearchOpen(false);
                  } else {
                    setInlineSearchOpen(true);
                  }
                }}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
                style={{
                  color: inlineSearchOpen || inlineSearchQuery ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  backgroundColor: inlineSearchOpen ? 'var(--mo-bg-elevated)' : 'transparent',
                }}
                title={lx('Filter conversations', '搜索会话', '대화 필터')}
                aria-label={lx('Filter conversations', '搜索会话', '대화 필터')}
              >
                <Search className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={toggleSidebarDensity}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={
                  sidebarDensity === 'compact'
                    ? lx('Switch to Detailed rows', '切换为详情双行视图', '상세 두 줄 보기로 전환')
                    : lx('Switch to Compact rows', '切换为紧凑单行视图', '컴팩트 한 줄 보기로 전환')
                }
                aria-label={lx('Toggle row density', '切换列表密度', '목록 밀도 전환')}
              >
                {sidebarDensity === 'compact' ? (
                  <AlignJustify className="h-3.5 w-3.5" />
                ) : (
                  <LayoutList className="h-3.5 w-3.5" />
                )}
              </button>

              {onQuickCreateTask && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickCreateTask();
                    onCloseMobile?.();
                  }}
                  className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
                  style={{ color: 'var(--mo-fg-muted)' }}
                  title={lx('New task via chat (/task)', '通过对话新建任务 (/task)', '대화로 새 작업 만들기 (/task)')}
                  aria-label={lx('New task via chat', '通过对话新建任务', '대화로 새 작업 만들기')}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {filterOpen && (
              <div className="mo-popover-panel absolute left-2 top-8 z-30 w-44 rounded-2xl p-1">
                {(['all', 'inbox', 'working', 'snoozed', 'archived'] as TaskFilter[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setTaskFilter(key);
                      setFilterOpen(false);
                    }}
                    className={`flex h-7 w-full cursor-pointer items-center justify-between rounded-lg px-2.5 text-left text-xs ${
                      taskFilter === key ? 'font-medium' : 'mo-hover'
                    }`}
                    style={{
                      backgroundColor: taskFilter === key ? 'var(--mo-bg-elevated)' : 'transparent',
                      color: taskFilter === key ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    <span>{filterLabels[key]}</span>
                    <span className="text-[10px] opacity-65 tabular-nums">{taskCounts[key]}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {inlineSearchOpen && (
            <div className="mt-1 px-2">
              <div
                className="flex h-7 items-center gap-1.5 rounded-full border px-2.5"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                <input
                  ref={inlineSearchInputRef}
                  value={inlineSearchQuery}
                  onChange={(e) => setInlineSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setInlineSearchQuery('');
                      setInlineSearchOpen(false);
                    }
                  }}
                  placeholder={lx('Filter by title, model...', '筛选标题、模型或引擎...', '제목, 모델, 엔진 검색...')}
                  className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                  style={{ color: 'var(--mo-fg-primary)' }}
                />
                {inlineSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setInlineSearchQuery('')}
                    className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    aria-label={lx('Clear filter', '清空筛选', '필터 지우기')}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {pinnedSessions.length > 0 && (
            <div className="mt-1.5 space-y-0.5">
              <div
                className="flex items-center gap-1.5 px-2.5 py-0.5 text-[11px]"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <Pin className="h-3 w-3 shrink-0" />
                <span>{lx('Pinned', '置顶', '고정됨')}</span>
              </div>
              {pinnedSessions.map((item) => renderSessionRow(item, true))}
            </div>
          )}

          <div
            className="mt-1.5 mb-0.5 flex items-center gap-1.5 px-2.5 text-[11px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <MessageSquare className="h-3 w-3 shrink-0" />
            <span>{t('sidebar.conversations')}</span>
          </div>

          <div className="space-y-0.5">
            {regularSessions.length === 0 && pinnedSessions.length === 0 ? (
              <div className="px-3 py-4 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {inlineSearchQuery
                  ? lx('No matching conversations', '没有匹配的会话', '일치하는 대화가 없습니다')
                  : t('sidebar.noConversations')}
              </div>
            ) : (
              regularSessions.map((item) => renderSessionRow(item, false))
            )}
          </div>

          {/* Floating Viewport-Clamped Task Action Menu */}
          {taskMenu && (() => {
            const sid = taskMenu.item.session.id;
            const isPinned = pinnedSet.has(sid);
            const isArchived = taskMenu.item.session.status === 'archived';
            const left =
              typeof window !== 'undefined' ? Math.max(8, Math.min(taskMenu.x, window.innerWidth - 196)) : taskMenu.x;
            const top =
              typeof window !== 'undefined' ? Math.max(8, Math.min(taskMenu.y, window.innerHeight - 250)) : taskMenu.y;

            return (
              <div
                ref={taskMenuRef}
                role="menu"
                className="mo-popover-panel fixed z-[75] w-44 rounded-2xl p-1 text-xs"
                style={{ left: `${left}px`, top: `${top}px`, color: 'var(--mo-fg-primary)' }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    togglePinSession(sid);
                    setTaskMenu(null);
                  }}
                  className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
                >
                  {isPinned ? <PinOff className="h-3.5 w-3.5 opacity-75" /> : <Pin className="h-3.5 w-3.5 opacity-75" />}
                  <span>
                    {isPinned
                      ? lx('Unpin', '取消置顶', '고정 해제')
                      : lx('Pin task', '置顶任务', '작업 고정')}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setTaskMenu(null);
                    void handleSnoozeSession(sid);
                  }}
                  className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
                >
                  <Clock className="h-3.5 w-3.5 opacity-75" />
                  <span>{lx('Snooze (+2h)', '稍后处理 (+2h)', '다시 알림 (+2h)')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setTaskMenu(null);
                    setEditingSessionId(sid);
                    setEditingTitle(taskMenu.item.session.title);
                  }}
                  className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
                >
                  <Pencil className="h-3.5 w-3.5 opacity-75" />
                  <span>{lx('Rename', '重命名', '이름 변경')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setTaskMenu(null);
                    void handleCopyShareLink(sid);
                  }}
                  className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
                >
                  {copiedShareId === sid ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5 opacity-75" />
                  )}
                  <span>
                    {copiedShareId === sid
                      ? lx('Link copied', '已复制链接', '링크 복사됨')
                      : lx('Copy share link', '复制分享链接', '공유 링크 복사')}
                  </span>
                </button>
                <div className="my-1 border-t" style={{ borderColor: 'var(--mo-border-default)' }} />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setTaskMenu(null);
                    void handleArchiveSession(sid, isArchived);
                  }}
                  className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
                >
                  {isArchived ? (
                    <RotateCcw className="h-3.5 w-3.5 opacity-75" />
                  ) : (
                    <Archive className="h-3.5 w-3.5 opacity-75" />
                  )}
                  <span>
                    {isArchived
                      ? lx('Restore', '恢复归档', '보관 복원')
                      : lx('Archive', '归档任务', '작업 보관')}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setTaskMenu(null);
                    void handleDeleteSession(sid);
                  }}
                  className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
                  style={{ color: 'var(--mo-status-error)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{lx('Delete', '删除任务', '삭제')}</span>
                </button>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Bottom User Account & Settings Card */}
      <div className="shrink-0 p-2.5">
        <div
          className="flex items-center justify-between gap-2 rounded-2xl border px-2.5 py-2 shadow-2xs"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <button
            type="button"
            onClick={() => navigateAndCloseMobile('settings')}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
            title={t('nav.settings')}
          >
            <div
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
              style={{
                backgroundColor: 'var(--mo-bg-elevated)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {avatarInitial}
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                {displayName}
              </div>
              <div className="truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {connMode === 'local'
                  ? lx('Local Only', '纯本地引擎', '로컬 전용')
                  : connMode === 'backend'
                    ? lx('Remote Backend', '远程后端', '원격 백엔드')
                    : lx('Hybrid · Cloud+Local', '混合 · 远程+本地', '하이브리드 · 원격+로컬')}{' '}
                · {t('auth.deviceCount').replace('{count}', String(profile.devices.length))}
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {walletBalanceMicros !== null && (
              <button
                type="button"
                onClick={() => navigateAndCloseMobile('models')}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px] font-medium tabular-nums"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-secondary)',
                }}
                title={lx(
                  `MateOne Cloud Credits (${walletPlanTier.toUpperCase()})`,
                  `MateOne AI 云端余额 (${walletPlanTier.toUpperCase()}) · 点击充值或管理模型`,
                  `MateOne 클라우드 크레딧 (${walletPlanTier.toUpperCase()}) · 클릭하여 모델 관리`,
                )}
              >
                <span>${(walletBalanceMicros / 1_000_000).toFixed(2)}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigateAndCloseMobile('models')}
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('nav.models')}
              aria-label={t('nav.models')}
            >
              <Cpu className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => navigateAndCloseMobile('settings')}
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('nav.settings')}
              aria-label={t('nav.settings')}
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
