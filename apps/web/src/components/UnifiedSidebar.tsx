import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Bot,
  Brain,
  ChevronDown,
  CirclePlus,
  Clock,
  Cpu,
  Ellipsis,
  GitFork,
  GitPullRequest,
  Inbox,
  Laptop,
  LogOut,
  MessageSquare,
  PanelLeft,
  Pencil,
  Plug,
  Plus,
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
import { apiRequest, type AccountProfile } from '../lib/api';
import {
  CONNECTION_CHANGED_EVENT,
  getConnectionConfig,
  type ExecutionMode,
} from '../lib/connection';
import { isSettingsSection, sectionToPath, type NavSection } from '../lib/router';

export interface SidebarBotSummary {
  id: string;
  name: string;
  rolePrompt: string | null;
  defaultHarness: string;
  defaultModel: string | null;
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

const MORE_MENU_SECTIONS: NavSection[] = ['inbox', 'goals', 'orca', 'prs', 'workflows'];

function formatRelativeTime(timestampMs: number, isZh: boolean): string {
  if (!timestampMs || timestampMs <= 0) return isZh ? '刚刚' : 'now';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return isZh ? '刚刚' : 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return isZh ? `${diffMin} 分钟` : `${diffMin}m`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return isZh ? `${diffHours} 小时` : `${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return isZh ? `${diffDays} 天` : `${diffDays}d`;
  const diffMonths = Math.floor(diffDays / 30);
  return isZh ? `${diffMonths} 个月` : `${diffMonths}mo`;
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
  const isZh = locale === 'zh-CN';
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
    return [...raw].sort((a, b) => (b.session.updatedAt || 0) - (a.session.updatedAt || 0));
  }, [groupedSessions, taskFilter]);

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
    snoozed: isZh ? '稍后处理' : 'Snoozed',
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
          <div
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: 'var(--mo-send-bg)',
              color: 'var(--mo-send-fg)',
            }}
          >
            <Bot className="h-3.5 w-3.5" />
          </div>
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
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between px-3">
            <span className="text-[11px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('sidebar.companions')}
            </span>
            <button
              type="button"
              onClick={() => navigateAndCloseMobile('bots')}
              className="mo-hover cursor-pointer rounded px-1 py-0.5 text-[11px]"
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
                {bots.slice(0, 5).map((bot) => (
                  <button
                    key={bot.id}
                    type="button"
                    onClick={() => {
                      onStartCompanionChat(bot);
                      onCloseMobile?.();
                    }}
                    className="mo-hover flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors"
                  >
                    <div
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--mo-bg-elevated)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {bot.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="truncate text-[13px] font-medium"
                          style={{ color: 'var(--mo-fg-primary)' }}
                        >
                          {bot.name}
                        </span>
                        <span className="shrink-0 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {formatRelativeTime(bot.updatedAt, isZh)}
                        </span>
                      </div>
                      <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {bot.rolePrompt || bot.defaultHarness}
                      </div>
                    </div>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => navigateAndCloseMobile('bots')}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1 text-[11px]"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  <span>{isZh ? '管理伙伴 / 对话招聘' : 'Manage companions'}</span>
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
                <div
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  M
                </div>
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
        <div className="mt-4 flex min-h-0 flex-1 flex-col">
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

            {onQuickCreateTask && (
              <button
                type="button"
                onClick={() => {
                  onQuickCreateTask();
                  onCloseMobile?.();
                }}
                className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={isZh ? '通过对话新建任务 (/task)' : 'New task via chat (/task)'}
                aria-label={isZh ? '通过对话新建任务' : 'New task via chat'}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}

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

          <div
            className="mt-1.5 mb-1 flex items-center gap-1.5 px-3 text-[11px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <MessageSquare className="h-3 w-3 shrink-0" />
            <span>{t('sidebar.conversations')}</span>
          </div>

          <div className="space-y-1">
            {visibleSessions.length === 0 ? (
              <div className="px-3 py-4 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('sidebar.noConversations')}
              </div>
            ) : (
              visibleSessions.map((item) => {
                const active = activeSection === 'chat' && activeSessionId === item.session.id;
                const isEditing = editingSessionId === item.session.id;
                const subLabel =
                  item.session.modelId ||
                  (item.session.workingDir && item.session.workingDir !== '.'
                    ? item.session.workingDir.split('/').pop()
                    : null) ||
                  item.session.harnessKind;

                return (
                  <div
                    key={item.session.id}
                    className={`group relative rounded-xl border px-2.5 py-2 transition-colors ${
                      active ? 'shadow-2xs' : 'mo-hover border-transparent'
                    }`}
                    style={{
                      backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
                      borderColor: active ? 'var(--mo-border-default)' : 'transparent',
                    }}
                  >
                    {isEditing ? (
                      <input
                        autoFocus
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onBlur={() => void handleRenameSession(item.session.id, editingTitle)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleRenameSession(item.session.id, editingTitle);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingSessionId(null);
                          }
                        }}
                        className="w-full rounded border bg-transparent px-1.5 py-0.5 text-xs outline-none"
                        style={{ borderColor: 'var(--mo-border-focus)', color: 'var(--mo-fg-primary)' }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigateAndCloseMobile('chat', item.session.id)}
                        onDoubleClick={() => {
                          setEditingSessionId(item.session.id);
                          setEditingTitle(item.session.title);
                        }}
                        className="w-full cursor-pointer text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="min-w-0 flex-1 truncate text-[13px] font-medium group-hover:pr-10"
                            style={{
                              color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                            }}
                          >
                            {item.session.title}
                          </span>
                          <span
                            className="shrink-0 text-[10px] group-hover:hidden"
                            style={{ color: 'var(--mo-fg-muted)' }}
                          >
                            {formatRelativeTime(item.session.updatedAt, isZh)}
                          </span>
                        </div>
                        <div
                          className="mt-0.5 truncate pr-10 text-[11px]"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          {subLabel}
                        </div>
                      </button>
                    )}

                    {!isEditing && (
                      <div className="absolute right-2 top-2 hidden items-center gap-0.5 group-hover:flex">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSnoozeSession(item.session.id);
                          }}
                          className="mo-hover cursor-pointer rounded p-0.5"
                          style={{ color: 'var(--mo-fg-muted)' }}
                          aria-label={isZh ? '稍后处理' : 'Snooze'}
                          title={isZh ? '稍后处理' : 'Snooze'}
                        >
                          <Clock className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleArchiveSession(item.session.id, item.session.status === 'archived');
                          }}
                          className="mo-hover cursor-pointer rounded p-0.5"
                          style={{ color: 'var(--mo-fg-muted)' }}
                          aria-label={
                            item.session.status === 'archived'
                              ? isZh
                                ? '恢复归档'
                                : 'Restore'
                              : isZh
                                ? '归档'
                                : 'Archive'
                          }
                          title={
                            item.session.status === 'archived'
                              ? isZh
                                ? '恢复归档'
                                : 'Restore'
                              : isZh
                                ? '归档'
                                : 'Archive'
                          }
                        >
                          <Archive className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingSessionId(item.session.id);
                            setEditingTitle(item.session.title);
                          }}
                          className="mo-hover cursor-pointer rounded p-0.5"
                          style={{ color: 'var(--mo-fg-muted)' }}
                          aria-label={t('chat.renameSession')}
                          title={t('chat.renameSession')}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteSession(item.session.id);
                          }}
                          className="mo-hover cursor-pointer rounded p-0.5"
                          style={{ color: 'var(--mo-fg-muted)' }}
                          aria-label={`Delete ${item.session.title}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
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
                  ? (isZh ? '纯本地引擎' : 'Local Only')
                  : connMode === 'backend'
                    ? (isZh ? '远程后端' : 'Remote Backend')
                    : (isZh ? '混合 · 远程+本地' : 'Hybrid · Cloud+Local')}{' '}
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
                title={
                  isZh
                    ? `MateOne AI 云端余额 (${walletPlanTier.toUpperCase()}) · 点击充值或管理模型`
                    : `MateOne Cloud Credits (${walletPlanTier.toUpperCase()})`
                }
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
