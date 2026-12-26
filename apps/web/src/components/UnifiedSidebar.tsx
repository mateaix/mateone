import { SidebarCompanionsSection } from './SidebarCompanionsSection';
import { SidebarGroupedSessionsList } from './SidebarGroupedSessionsList';
import { SidebarTaskMenu } from './SidebarTaskMenu';
import { SidebarNavCustomizeModal } from './SidebarNavCustomizeModal';
import {
  readSidebarNavPrefs,
  type CustomizableNavId,
  type SidebarNavPrefs,
} from './sidebarNavPrefs';
import {
  computeVisibleUnreadIds,
  effectiveSidebarSortTimestamp,
  formatSidebarRelativeTime,
  groupSessionsByProject,
  readCollapsedProjects,
  readGroupByProject,
  readPinnedSessionIds,
  readSidebarDensity,
  reconcileRunningActivityAnchors,
  writeCollapsedProjects,
  writeGroupByProject,
  writePinnedSessionIds,
} from './sidebarTaskGrouping';
import { CompanionAvatar } from '../features/bots/CompanionAvatar';
import type { BotGroup } from '../features/bots/companionTypes';
import {
  SESSION_OUTCOME_SNIPPETS_EVENT,
  readSessionOutcomeSnippets,
} from '../features/workspace/deliverableArtifacts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignJustify,
  Archive,
  ArrowLeft,
  Bot,
  Brain,
  Check,
  ChevronDown,
  CircleDot,
  CirclePlus,
  Clock,
  Cpu,
  Ellipsis,
  EllipsisVertical,
  FolderKanban,
  FolderTree,
  GitFork,
  GitPullRequest,
  Inbox,
  Laptop,
  LayoutGrid,
  LayoutList,
  Link2,
  Loader2,
  LogOut,
  MailOpen,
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
import { apiRequest, resolveApiUrl, type AccountProfile } from '../lib/api';
import { copyTextToClipboard } from '../lib/clipboard';
import {
  CONNECTION_CHANGED_EVENT,
  getConnectionConfig,
  type ExecutionMode,
} from '../lib/connection';
import { isSettingsSection, sectionToPath, type NavSection } from '../lib/router';
import { normalizeBotProfile } from '../features/bots/companionTypes';
import {
  STREAMING_SESSIONS_EVENT,
  getActiveStreamingSessionIds,
} from '../features/workspace/useStreamBuffer';
import {
  clearAllSessionUnread,
  clearSessionUnread,
  getHighestUnreadTone,
  readUnreadSessionMap,
  subscribeUnreadChanges,
  toggleSessionUnread,
  type SessionUnreadMeta,
} from './sidebarUnread';
import {
  SidebarUnreadHeaderControls,
  SidebarUnreadStatusIcon,
  SidebarUnreadTag,
} from './SidebarUnreadBadge';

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

const DENSITY_STORAGE_KEY = 'mateone.sidebarDensity';

export interface UnifiedSidebarProps {
  profile: AccountProfile;
  activeSection: NavSection;
  activeSessionId: string | null;
  sessionsRefreshKey: number;
  onSessionsMutated: () => void;
  onSelectSection: (section: NavSection, sessionId?: string | null, queryStr?: string) => void;
  onNewChat: () => void;
  onQuickCreateTask?: () => void;
  onStartCompanionChat: (bot: SidebarBotSummary) => void;
  onOpenCommandPalette: () => void;
  onExitSettings: () => void;
  onCollapseDesktop?: () => void;
  onCloseMobile?: () => void;
  onUnreadSummaryChange?: (unreadCount: number) => void;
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
  onUnreadSummaryChange,
  onSignOut,
}: UnifiedSidebarProps) {
  const { t, locale } = useI18n();
  const inSettingsMode = isSettingsSection(activeSection);

  const [bots, setBots] = useState<SidebarBotSummary[]>([]);
  const [botGroups, setBotGroups] = useState<BotGroup[]>([]);
  const [groupedSessions, setGroupedSessions] = useState<SidebarInboxGrouped>({
    inbox: [],
    working: [],
    snoozed: [],
    archived: [],
  });
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [navPrefs, setNavPrefs] = useState<SidebarNavPrefs>(() => readSidebarNavPrefs());
  const [navCustomizeOpen, setNavCustomizeOpen] = useState(false);
  const [settingsQuery, setSettingsQuery] = useState('');
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [connMode, setConnMode] = useState<ExecutionMode>(() => getConnectionConfig().mode);
  const [walletBalanceMicros, setWalletBalanceMicros] = useState<number | null>(null);
  const [walletPlanTier, setWalletPlanTier] = useState<string>('starter');
  const [sidebarDensity, setSidebarDensity] = useState<SidebarDensity>(() => readSidebarDensity());
  const [outcomeSnippets, setOutcomeSnippets] = useState<Record<string, string>>(() =>
    readSessionOutcomeSnippets(),
  );
  useEffect(() => {
    const syncSnippets = () => setOutcomeSnippets(readSessionOutcomeSnippets());
    window.addEventListener(SESSION_OUTCOME_SNIPPETS_EVENT, syncSnippets);
    window.addEventListener('storage', syncSnippets);
    return () => {
      window.removeEventListener(SESSION_OUTCOME_SNIPPETS_EVENT, syncSnippets);
      window.removeEventListener('storage', syncSnippets);
    };
  }, []);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => readPinnedSessionIds());
  const [unreadMap, setUnreadMap] = useState<Record<string, SessionUnreadMeta>>(() =>
    readUnreadSessionMap(),
  );
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [groupByProject, setGroupByProject] = useState<boolean>(() => readGroupByProject());
  const [collapsedProjectKeys, setCollapsedProjectKeys] = useState<string[]>(() =>
    readCollapsedProjects(),
  );
  const [streamingIds, setStreamingIds] = useState<string[]>(() => getActiveStreamingSessionIds());
  const runningAnchorsRef = useRef<Map<string, number>>(new Map());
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
    const [grouped, botList, groupList] = await Promise.all([
      apiRequest<SidebarInboxGrouped>('/api/v1/sessions/inbox').catch(
        () => ({ inbox: [], working: [], snoozed: [], archived: [] }) as SidebarInboxGrouped,
      ),
      apiRequest<SidebarBotSummary[]>('/api/v1/bots').catch(() => [] as SidebarBotSummary[]),
      apiRequest<BotGroup[]>('/api/v1/bot-groups').catch(() => [] as BotGroup[]),
    ]);
    setGroupedSessions({
      inbox: grouped.inbox ?? [],
      working: grouped.working ?? [],
      snoozed: grouped.snoozed ?? [],
      archived: grouped.archived ?? [],
    });
    setBots(botList ?? []);
    setBotGroups(Array.isArray(groupList) ? groupList : []);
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

  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const unreadSet = useMemo(() => new Set(Object.keys(unreadMap)), [unreadMap]);

  useEffect(() => {
    const syncUnread = () => setUnreadMap(readUnreadSessionMap());
    const syncStreaming = () => setStreamingIds(getActiveStreamingSessionIds());
    const unsubUnread = subscribeUnreadChanges(syncUnread);
    window.addEventListener(STREAMING_SESSIONS_EVENT, syncStreaming);
    return () => {
      unsubUnread();
      window.removeEventListener(STREAMING_SESSIONS_EVENT, syncStreaming);
    };
  }, []);
  const streamingSet = useMemo(() => new Set(streamingIds), [streamingIds]);
  const collapsedProjectsSet = useMemo(() => new Set(collapsedProjectKeys), [collapsedProjectKeys]);

  // Anchor first-seen running timestamps so concurrent streaming doesn't jump sidebar order
  const runningAnchors = useMemo(() => {
    const updatedMap = new Map<string, number>();
    for (const grp of [
      groupedSessions.inbox,
      groupedSessions.working,
      groupedSessions.snoozed,
      groupedSessions.archived,
    ]) {
      for (const item of grp) updatedMap.set(item.session.id, item.session.updatedAt || 0);
    }
    const next = reconcileRunningActivityAnchors(runningAnchorsRef.current, streamingSet, updatedMap);
    runningAnchorsRef.current = next;
    return next;
  }, [groupedSessions, streamingSet]);

  const { unreadCount, highestUnreadTone } = useMemo(() => {
    const presentIds = computeVisibleUnreadIds(groupedSessions, unreadMap, taskFilter);
    return {
      unreadCount: presentIds.length,
      highestUnreadTone: getHighestUnreadTone(unreadMap, presentIds),
    };
  }, [groupedSessions, unreadMap, taskFilter]);

  useEffect(() => {
    onUnreadSummaryChange?.(unreadCount);
  }, [onUnreadSummaryChange, unreadCount]);

  useEffect(() => {
    if (unreadCount === 0 && unreadOnly) setUnreadOnly(false);
  }, [unreadCount, unreadOnly]);

  useEffect(() => {
    const tryClearActive = () => {
      if (
        activeSection === 'chat' &&
        activeSessionId &&
        unreadMap[activeSessionId] &&
        (typeof document === 'undefined' || !document.hidden)
      ) {
        setUnreadMap(clearSessionUnread(activeSessionId));
      }
    };
    tryClearActive();
    document.addEventListener('visibilitychange', tryClearActive);
    return () => document.removeEventListener('visibilitychange', tryClearActive);
  }, [activeSection, activeSessionId, unreadMap]);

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
    const sorted = [...raw].sort(
      (a, b) =>
        effectiveSidebarSortTimestamp(b.session.id, b.session.updatedAt, runningAnchors) -
        effectiveSidebarSortTimestamp(a.session.id, a.session.updatedAt, runningAnchors),
    );
    const unreadFiltered = unreadOnly ? sorted.filter((item) => unreadSet.has(item.session.id)) : sorted;
    const q = inlineSearchQuery.trim().toLowerCase();
    if (!q) return unreadFiltered;
    return unreadFiltered.filter((item) => {
      const s = item.session;
      return (
        s.title.toLowerCase().includes(q) ||
        (s.modelId ?? '').toLowerCase().includes(q) ||
        (s.harnessKind ?? '').toLowerCase().includes(q) ||
        (s.workingDir ?? '').toLowerCase().includes(q)
      );
    });
  }, [groupedSessions, taskFilter, inlineSearchQuery, unreadOnly, unreadSet, runningAnchors]);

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

  const projectBuckets = useMemo(() => {
    if (!groupByProject) return [];
    return groupSessionsByProject(regularSessions, runningAnchors, t('sidebar.defaultProjectGroup'));
  }, [groupByProject, regularSessions, runningAnchors, t]);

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
    snoozed: t('sidebar.filterSnoozed'),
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

  const navIcons: Record<CustomizableNavId, typeof Inbox> = useMemo(
    () => ({
      apps: LayoutGrid,
      projects: FolderKanban,
      scheduler: Timer,
      skills: Plug,
      inbox: Inbox,
      goals: Target,
      orca: Users,
      prs: GitPullRequest,
      workflows: GitFork,
    }),
    [],
  );

  const navLabels: Record<CustomizableNavId, string> = useMemo(
    () => ({
      apps: t('nav.apps'),
      projects: t('nav.projects'),
      scheduler: t('nav.automations'),
      skills: t('nav.plugins'),
      inbox: t('nav.inbox'),
      goals: t('nav.goals'),
      orca: t('nav.orca'),
      prs: t('nav.prs'),
      workflows: t('nav.workflows'),
    }),
    [t],
  );

  const pinnedNavItems = useMemo(
    () =>
      navPrefs.order
        .filter((id) => navPrefs.pinnedIds.includes(id) && !navPrefs.hiddenIds.includes(id))
        .map((id) => ({ id, label: navLabels[id], icon: navIcons[id] })),
    [navPrefs, navLabels, navIcons],
  );

  const moreItems = useMemo(
    () =>
      navPrefs.order
        .filter((id) => !navPrefs.pinnedIds.includes(id) && !navPrefs.hiddenIds.includes(id))
        .map((id) => ({ id, label: navLabels[id], icon: navIcons[id] })),
    [navPrefs, navLabels, navIcons],
  );

  const isMoreSectionActive = moreItems.some((item) => item.id === activeSection);

  const navigateAndCloseMobile = (section: NavSection, sessionId?: string | null, queryStr?: string) => {
    if (section === 'chat' && sessionId && unreadSet.has(sessionId)) {
      setUnreadMap(clearSessionUnread(sessionId));
    }
    onSelectSection(section, sessionId, queryStr);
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
            aria-label={t('sidebar.collapse')}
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
    const unreadMeta = !active ? unreadMap[sid] : undefined;
    const isUnread = Boolean(unreadMeta);
    const subLabel =
      item.session.modelId ||
      (item.session.workingDir && item.session.workingDir !== '.'
        ? item.session.workingDir.split('/').pop()
        : null) ||
      item.session.harnessKind;
    const isCompact = sidebarDensity === 'compact';
    const outcomeSnippet = outcomeSnippets[sid];
    const showOutcomeLine = Boolean(outcomeSnippet) || !isCompact;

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
          showOutcomeLine ? 'rounded-xl px-2.5 py-1.5' : 'h-8 rounded-full pl-2.5 pr-1.5'
        } ${active || isMenuOpen ? 'shadow-2xs' : 'mo-hover'}`}
        style={{
          backgroundColor: active || isMenuOpen ? 'var(--mo-composer-bg)' : 'transparent',
          boxShadow: active ? 'inset 0 0 0 1px var(--mo-border-default)' : undefined,
        }}
        title={`${item.session.title} · ${outcomeSnippet || subLabel}`}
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
              <span className="relative flex w-3.5 shrink-0 items-center justify-center">
                {streamingSet.has(sid) ? (
                  <span title={t('sidebar.generatingReply')}>
                    <Loader2
                      data-testid={`sidebar-streaming-dot-${sid}`}
                      className="h-3 w-3 animate-spin text-blue-500"
                    />
                  </span>
                ) : isUnread && unreadMeta ? (
                  <SidebarUnreadStatusIcon sid={sid} reason={unreadMeta.reason} t={t} />
                ) : isPinned ? (
                  <Pin className="h-3 w-3 opacity-75" style={{ color: 'var(--mo-fg-muted)' }} />
                ) : (
                  <MessageSquare className="h-3 w-3 opacity-60" style={{ color: 'var(--mo-fg-muted)' }} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div
                  className={`truncate text-[13px] ${active ? 'font-medium' : isUnread ? 'font-semibold' : 'font-normal'}`}
                  style={{
                    color: active || isUnread ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                  }}
                >
                  {item.session.title}
                </div>
                {showOutcomeLine && (
                  <div
                    data-testid={`sidebar-outcome-${sid}`}
                    className="truncate text-[11px] leading-snug"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {outcomeSnippet || subLabel}
                  </div>
                )}
              </div>
            </button>

            <div className="relative ml-1 flex h-6 shrink-0 items-center justify-end gap-1">
              <div
                className={`items-center gap-1 ${
                  isMenuOpen ? 'hidden' : 'flex group-hover:hidden group-focus-within:hidden'
                }`}
              >
                {unreadMeta && (
                  <SidebarUnreadTag sid={sid} reason={unreadMeta.reason} t={t} compact />
                )}
                <span
                  className="text-[11px] tabular-nums"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  {formatSidebarRelativeTime(item.session.updatedAt, t)}
                </span>
              </div>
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
                      ? t('sidebar.restore')
                      : t('sidebar.archive')
                  }
                  title={
                    item.session.status === 'archived'
                      ? t('sidebar.restore')
                      : t('sidebar.archive')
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
                  aria-label={t('sidebar.taskActions')}
                  title={t('sidebar.taskActions')}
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
            aria-label={t('sidebar.collapse')}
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

          {pinnedNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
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
                className={`flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-[13px] font-medium transition-colors ${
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
                <button
                  type="button"
                  data-testid="sidebar-customize-nav-btn"
                  onClick={() => {
                    setMoreOpen(false);
                    setNavCustomizeOpen(true);
                  }}
                  className="mo-hover flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium"
                  style={{ color: 'var(--mo-fg-secondary)' }}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t('sidebarNav.customize')}</span>
                </button>
              </div>
            )}
          </div>
        </nav>

        {/* Companions & Groups Section (伙伴与群聊) */}
        <SidebarCompanionsSection
          isZh={locale === 'zh-CN'}
          bots={bots}
          groups={botGroups}
          searchQuery={inlineSearchQuery}
          activeSection={activeSection}
          streamingSessionIds={streamingIds}
          unreadSessionIds={Object.keys(unreadMap)}
          onStartCompanionChat={onStartCompanionChat}
          onOpenGroup={(gid) => navigateAndCloseMobile('bots', null, `tab=groups&group=${encodeURIComponent(gid)}`)}
          onNavigateBots={(query) => navigateAndCloseMobile('bots', null, query)}
          onOpenBotSettings={(bid) => navigateAndCloseMobile('bots', null, `edit=${encodeURIComponent(bid)}`)}
          onCloseMobile={onCloseMobile}
          onMutated={() => void loadSidebarData()}
        />

        {/* All Tasks Filter + Unified Conversations List */}
        <div className="mt-3 flex min-h-0 flex-1 flex-col">
          <div className="relative flex items-center justify-between gap-1 px-2" ref={filterPopoverRef}>
            <button
              type="button"
              data-testid="sidebar-task-filter-btn"
              onClick={() => setFilterOpen((v) => !v)}
              className="mo-hover inline-flex h-7 min-w-0 shrink cursor-pointer items-center gap-1 rounded-lg px-1.5 text-xs font-medium whitespace-nowrap"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              <span className="truncate">{filterLabels[taskFilter]}</span>
              <span className="shrink-0 text-[10px] opacity-65 tabular-nums">{taskCounts[taskFilter]}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
            </button>

            <div className="flex shrink-0 items-center gap-0.5">
              <SidebarUnreadHeaderControls
                unreadCount={unreadCount}
                unreadOnly={unreadOnly}
                highestTone={highestUnreadTone}
                onToggleUnreadOnly={() => setUnreadOnly((v) => !v)}
                onMarkAllRead={() => setUnreadMap(clearAllSessionUnread())}
                t={t}
              />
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
                className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-lg"
                style={{
                  color: inlineSearchOpen || inlineSearchQuery ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  backgroundColor: inlineSearchOpen ? 'var(--mo-bg-elevated)' : 'transparent',
                }}
                title={t('sidebar.filterConversations')}
                aria-label={t('sidebar.filterConversations')}
              >
                <Search className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                data-testid="sidebar-group-project-btn"
                onClick={() => {
                  setGroupByProject((prev) => {
                    const next = !prev;
                    writeGroupByProject(next);
                    return next;
                  });
                }}
                className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-lg"
                style={{
                  color: groupByProject ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  backgroundColor: groupByProject ? 'var(--mo-bg-elevated)' : 'transparent',
                }}
                title={groupByProject ? t('sidebar.flatList') : t('sidebar.groupByProject')}
                aria-label={groupByProject ? t('sidebar.flatList') : t('sidebar.groupByProject')}
              >
                <FolderTree className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={toggleSidebarDensity}
                className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-lg"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={
                  sidebarDensity === 'compact'
                    ? t('sidebar.switchDetailedRows')
                    : t('sidebar.switchCompactRows')
                }
                aria-label={t('sidebar.toggleDensity')}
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
                  className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-lg"
                  style={{ color: 'var(--mo-fg-muted)' }}
                  title={t('sidebar.newTaskViaChat')}
                  aria-label={t('sidebar.newTaskViaChatShort')}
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
                  placeholder={t('sidebar.searchPlaceholder')}
                  className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                  style={{ color: 'var(--mo-fg-primary)' }}
                />
                {inlineSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setInlineSearchQuery('')}
                    className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    aria-label={t('sidebar.clearFilter')}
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
                <span>{t('sidebar.pinned')}</span>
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
                  ? t('sidebar.noMatchingConversations')
                  : t('sidebar.noConversations')}
              </div>
            ) : groupByProject ? (
              <SidebarGroupedSessionsList
                buckets={projectBuckets}
                collapsedProjects={collapsedProjectsSet}
                onToggleCollapse={(key) =>
                  setCollapsedProjectKeys((prev) => {
                    const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
                    writeCollapsedProjects(next);
                    return next;
                  })
                }
                renderRow={(item) => renderSessionRow(item, false)}
              />
            ) : (
              regularSessions.map((item) => renderSessionRow(item, false))
            )}
          </div>

          {/* Floating Viewport-Clamped Task Action Menu */}
          {taskMenu && (
            <SidebarTaskMenu
              menuRef={taskMenuRef}
              target={taskMenu.item.session}
              x={taskMenu.x}
              y={taskMenu.y}
              isPinned={pinnedSet.has(taskMenu.item.session.id)}
              isUnread={unreadSet.has(taskMenu.item.session.id)}
              copiedShare={copiedShareId === taskMenu.item.session.id}
              onTogglePin={() => togglePinSession(taskMenu.item.session.id)}
              onToggleUnread={() => setUnreadMap(toggleSessionUnread(taskMenu.item.session.id))}
              onSnooze={() => void handleSnoozeSession(taskMenu.item.session.id)}
              onRename={() => {
                setEditingSessionId(taskMenu.item.session.id);
                setEditingTitle(taskMenu.item.session.title);
              }}
              onCopyShare={() => void handleCopyShareLink(taskMenu.item.session.id)}
              onArchiveToggle={(isArch) => void handleArchiveSession(taskMenu.item.session.id, isArch)}
              onDelete={() => void handleDeleteSession(taskMenu.item.session.id)}
              onClose={() => setTaskMenu(null)}
            />
          )}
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
                  ? t('sidebar.modeLocalOnly')
                  : connMode === 'backend'
                    ? t('sidebar.modeRemoteBackend')
                    : t('sidebar.modeHybrid')}{' '}
                · {t('auth.deviceCount', { count: profile.devices.length })}
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {walletBalanceMicros !== null && !(connMode === 'local' && walletBalanceMicros <= 0) && (
              <button
                type="button"
                onClick={() => navigateAndCloseMobile('models')}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px] font-medium tabular-nums"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-secondary)',
                }}
                title={t('sidebar.cloudCreditsTooltip', { tier: walletPlanTier.toUpperCase() })}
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

      <SidebarNavCustomizeModal
        open={navCustomizeOpen}
        prefs={navPrefs}
        labels={navLabels}
        icons={navIcons}
        onChange={setNavPrefs}
        onClose={() => setNavCustomizeOpen(false)}
      />
    </div>
  );
}
