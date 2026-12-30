import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import {
  Bot,
  Brain,
  CalendarClock,
  Cpu,
  Database,
  FlaskConical,
  FolderKanban,
  GitBranch,
  GitPullRequest,
  Inbox,
  Laptop,
  Layers,
  LayoutGrid,
  Menu,
  MessageSquare,
  PanelLeft,
  Puzzle,
  Search,
  Settings,
  Shield,
  Terminal,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { apiRequest, type AccountProfile } from '../lib/api';
import { isTauriDesktop } from '../lib/connection';
import { getMainHeaderLeftPaddingClass, useDesktopChrome } from '../lib/desktopChrome';
import {
  checkDesktopAppUpdate,
  getDesktopRuntimeInfo,
  type DesktopAppUpdateInfo,
} from '../lib/localRuntime';
import type { NavSection } from '../lib/router';
const CommandPaletteModal = lazy(() =>
  import('./CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal })),
);
import { DesktopWindowControls } from './DesktopWindowControls';
const ShortcutCheatSheetModal = lazy(() =>
  import('./ShortcutCheatSheetModal').then((m) => ({ default: m.ShortcutCheatSheetModal })),
);
import { DeviceStatusModal } from '../features/devices/status/DeviceStatusModal';
const DevToolkitModal = lazy(() =>
  import('../features/workbench/DevToolkitModal').then((m) => ({ default: m.DevToolkitModal })),
);
const WhatsNewModal = lazy(() =>
  import('../features/updates/WhatsNewModal').then((m) => ({ default: m.WhatsNewModal })),
);
import {
  markWhatsNewSeen,
  OPEN_WHATS_NEW_EVENT,
  publishDesktopUpdateInfo,
  shouldAutoOpenWhatsNew,
  type OpenWhatsNewDetail,
} from '../features/updates/releaseNotesData';
const OPEN_DEV_TOOLKIT_EVENT = 'mateone:open-dev-toolkit';
import { DeviceStatusHeaderPill } from '../features/devices/status/DeviceStatusHeaderPill';
import { NewDeviceArrivalToast } from '../features/devices/status/NewDeviceArrivalToast';
import { ControlledBanner } from '../features/devices/status/ControlledBanner';
import { readUnreadSessionMap, subscribeUnreadChanges } from './sidebarUnread';
import { ThemeLanguageControls } from './ThemeLanguageControls';
import { UnifiedSidebar, type SidebarBotSummary } from './UnifiedSidebar';

export type { NavSection } from '../lib/router';

interface HarnessDescriptor {
  id: string;
  name: string;
  engine: string;
  supportsWorktrees: boolean;
  supportsCrossHarnessHandoff: boolean;
  status: string;
}

interface HealthSummary {
  stack: string;
  database: string;
  rustBridgeHealthy: boolean;
  harnesses: HarnessDescriptor[];
}

interface AppShellProps {
  profile: AccountProfile;
  activeSection: NavSection;
  activeSessionId?: string | null;
  sessionsRefreshKey?: number;
  onSessionsMutated?: () => void;
  desktopSidebarCollapsed?: boolean;
  onToggleDesktopSidebar?: () => void;
  mobileMenuOpen?: boolean;
  onMobileMenuOpenChange?: (open: boolean) => void;
  onSelectSection: (section: NavSection, sessionId?: string | null, queryStr?: string) => void;
  onNewChat?: () => void;
  onQuickCreateTask?: () => void;
  onStartCompanionChat?: (bot: SidebarBotSummary) => void;
  onExitSettings?: () => void;
  hideTopHeader?: boolean;
  fullBleed?: boolean;
  onSignOut: () => void;
  children?: ReactNode;
}

export function AppShell({
  profile,
  activeSection,
  activeSessionId = null,
  sessionsRefreshKey = 0,
  onSessionsMutated,
  desktopSidebarCollapsed = false,
  onToggleDesktopSidebar,
  mobileMenuOpen: controlledMobileOpen,
  onMobileMenuOpenChange,
  onSelectSection,
  onNewChat,
  onQuickCreateTask,
  onStartCompanionChat,
  onExitSettings,
  hideTopHeader = false,
  fullBleed = false,
  onSignOut,
  children,
}: AppShellProps) {
  const { t } = useI18n();
  const chrome = useDesktopChrome();
  const [internalMobileOpen, setInternalMobileOpen] = useState(false);
  const mobileMenuOpen = controlledMobileOpen ?? internalMobileOpen;
  const setMobileMenuOpen = onMobileMenuOpenChange ?? setInternalMobileOpen;
  const [cmdOpen, setCmdOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toolkitOpen, setToolkitOpen] = useState(false);
  const [toolkitRestoreNonce, setToolkitRestoreNonce] = useState(0);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [whatsNewScope, setWhatsNewScope] = useState<'latest' | 'recent'>('latest');
  const [whatsNewUpdateInfo, setWhatsNewUpdateInfo] = useState<DesktopAppUpdateInfo | null>(null);
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [unreadCount, setUnreadCount] = useState<number>(
    () => Object.keys(readUnreadSessionMap()).length,
  );

  useEffect(() => {
    const sync = () => setUnreadCount(Object.keys(readUnreadSessionMap()).length);
    return subscribeUnreadChanges(sync);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const lower = e.key.toLowerCase();
      if (lower === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === '/' || (e.shiftKey && e.key === '?')) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (lower === 'n' && !e.shiftKey && !e.altKey) {
        const tag = (document.activeElement?.tagName ?? '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        if (onNewChat) {
          onNewChat();
        } else {
          onSelectSection('chat', null);
        }
      }
    };
    const onOpenShortcuts = () => setShortcutsOpen(true);
    const onOpenToolkit = () => {
      setToolkitOpen(true);
      setToolkitRestoreNonce((n) => n + 1);
    };
    const onOpenWhatsNew = (ev: Event) => {
      const detail = (ev as CustomEvent<OpenWhatsNewDetail>).detail;
      setWhatsNewScope(detail?.initialScope ?? 'latest');
      if (detail?.updateInfo !== undefined) {
        setWhatsNewUpdateInfo(detail.updateInfo);
      }
      setWhatsNewOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mateone:open-shortcuts', onOpenShortcuts);
    window.addEventListener(OPEN_DEV_TOOLKIT_EVENT, onOpenToolkit);
    window.addEventListener(OPEN_WHATS_NEW_EVENT, onOpenWhatsNew);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mateone:open-shortcuts', onOpenShortcuts);
      window.removeEventListener(OPEN_DEV_TOOLKIT_EVENT, onOpenToolkit);
      window.removeEventListener(OPEN_WHATS_NEW_EVENT, onOpenWhatsNew);
    };
  }, [onNewChat, onSelectSection]);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getDesktopRuntimeInfo()
        .then((rt) => {
          if (cancelled || !rt?.appVersion) return;
          if (shouldAutoOpenWhatsNew(rt.appVersion)) {
            setWhatsNewScope('latest');
            setWhatsNewOpen(true);
          }
          markWhatsNewSeen(rt.appVersion);
        })
        .catch(() => undefined);
      void checkDesktopAppUpdate()
        .then((info) => {
          if (cancelled) return;
          publishDesktopUpdateInfo(info);
          if (info.updateAvailable) {
            setWhatsNewUpdateInfo(info);
          }
        })
        .catch(() => undefined);
    }, 4000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (children) return;
    apiRequest<HealthSummary>('/api/v1/health')
      .then(setHealth)
      .catch(() => {
        // tolerate backend offline during standalone frontend preview
      });
  }, [children]);

  const navItems: { id: NavSection; label: string; icon: typeof Inbox }[] = [
    { id: 'chat', label: t('nav.newTask'), icon: MessageSquare },
    { id: 'apps', label: t('nav.apps'), icon: LayoutGrid },
    { id: 'projects', label: t('nav.projects'), icon: FolderKanban },
    { id: 'git', label: t('nav.git'), icon: GitBranch },
    { id: 'database', label: t('nav.database'), icon: Database },
    { id: 'api-studio', label: t('nav.apiStudio'), icon: FlaskConical },
    { id: 'artifacts', label: t('nav.artifacts'), icon: Layers },
    { id: 'scheduler', label: t('nav.automations'), icon: CalendarClock },
    { id: 'ssh', label: t('nav.ssh'), icon: Terminal },
    { id: 'skills', label: t('nav.plugins'), icon: Puzzle },
    { id: 'bots', label: t('sidebar.companions'), icon: Bot },
    { id: 'inbox', label: t('nav.inbox'), icon: Inbox },
    { id: 'prs', label: t('nav.prs'), icon: GitPullRequest },
    { id: 'models', label: t('nav.models'), icon: Cpu },
    { id: 'devices', label: t('nav.devices'), icon: Laptop },
    { id: 'memory', label: t('nav.memory'), icon: Brain },
    { id: 'im', label: t('nav.im'), icon: Bot },
    { id: 'admin', label: t('nav.admin'), icon: Shield },
    { id: 'settings', label: t('nav.settings'), icon: Settings },
  ];

  const activeNavLabel = navItems.find((i) => i.id === activeSection)?.label ?? activeSection;

  useEffect(() => {
    const prefix = unreadCount > 0 ? `(${unreadCount}) ` : '';
    document.title = `${prefix}${activeNavLabel} · ${t('app.title')}`;
  }, [activeNavLabel, t, unreadCount]);

  const renderSidebar = (isMobile: boolean) => (
    <UnifiedSidebar
      profile={profile}
      activeSection={activeSection}
      activeSessionId={activeSessionId}
      sessionsRefreshKey={sessionsRefreshKey}
      onSessionsMutated={() => onSessionsMutated?.()}
      onSelectSection={onSelectSection}
      onNewChat={() => {
        if (onNewChat) {
          onNewChat();
        } else {
          onSelectSection('chat', null);
        }
      }}
      onQuickCreateTask={onQuickCreateTask}
      onStartCompanionChat={(bot) => {
        if (onStartCompanionChat) {
          onStartCompanionChat(bot);
        } else {
          onSelectSection('bots');
        }
      }}
      onOpenCommandPalette={() => setCmdOpen(true)}
      onExitSettings={() => {
        if (onExitSettings) {
          onExitSettings();
        } else {
          onSelectSection('chat', null);
        }
      }}
      onCollapseDesktop={!isMobile ? onToggleDesktopSidebar : undefined}
      onCloseMobile={isMobile ? () => setMobileMenuOpen(false) : undefined}
      onUnreadSummaryChange={(count) => setUnreadCount(count)}
      onSignOut={onSignOut}
    />
  );

  return (
    <div
      className="flex h-screen overflow-hidden"
      style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
    >
      {/* Desktop Left Unified Sidebar */}
      <aside
        className={`hidden shrink-0 border-r transition-[width] duration-150 lg:block ${
          desktopSidebarCollapsed ? 'w-0 overflow-hidden border-r-0' : 'w-64'
        }`}
        style={{
          backgroundColor: 'var(--mo-bg-sidebar)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        {!desktopSidebarCollapsed && renderSidebar(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <aside
            className="h-full w-64 border-r"
            style={{
              backgroundColor: 'var(--mo-bg-sidebar)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            {renderSidebar(true)}
          </aside>
          <div
            className="flex-1 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {!hideTopHeader && (
          <header
            data-tauri-drag-region={chrome.dragRegion}
            data-testid="app-main-header"
            className={`flex h-12 shrink-0 items-center justify-between border-b pr-4 ${getMainHeaderLeftPaddingClass(chrome.isMacOverlay, desktopSidebarCollapsed)}`}
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="mo-hover rounded-lg border p-1.5 lg:hidden"
                style={{ borderColor: 'var(--mo-border-default)' }}
                aria-label={t('headerBar.openNav')}
              >
                <Menu className="h-4 w-4" />
              </button>
              {desktopSidebarCollapsed && onToggleDesktopSidebar && (
                <button
                  type="button"
                  onClick={onToggleDesktopSidebar}
                  className="mo-hover hidden h-7 w-7 cursor-pointer items-center justify-center rounded-lg border lg:inline-flex"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  title={t('sidebar.expand')}
                  aria-label={t('sidebar.expand')}
                >
                  <PanelLeft className="h-4 w-4" />
                </button>
              )}
              <span className="truncate text-sm font-semibold">{activeNavLabel}</span>
            </div>
            <div data-tauri-drag-region="false" className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                className={`mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg ${
                  desktopSidebarCollapsed ? 'inline-flex' : 'inline-flex lg:hidden'
                }`}
                style={{ color: 'var(--mo-fg-muted)' }}
                title={`${t('cmd.openPalette')} (⌘K)`}
                aria-label={t('cmd.openPalette')}
              >
                <Search className="h-3.5 w-3.5" />
              </button>
              {desktopSidebarCollapsed && <DeviceStatusHeaderPill />}
              <ThemeLanguageControls variant="icon" />
              <DesktopWindowControls chrome={chrome} />
            </div>
          </header>
        )}

        <main className={fullBleed ? 'min-h-0 flex-1 overflow-hidden' : 'flex-1 overflow-y-auto p-4 xl:p-6'}>
          {children ?? (
            <div className="mx-auto max-w-4xl space-y-6">
              <div
                className="rounded-xl border p-6"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <h2 className="text-lg font-semibold">{t('dashboard.welcome')}</h2>
                <p className="mt-1 text-sm" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('dashboard.subtitle')}
                </p>
                {health && (
                  <div className="mt-4 flex flex-wrap gap-2 text-xs">
                    <span
                      className="rounded-full border px-2.5 py-1"
                      style={{
                        backgroundColor: 'var(--mo-tone-success-bg)',
                        borderColor: 'var(--mo-tone-success-border)',
                        color: 'var(--mo-tone-success-fg)',
                      }}
                    >
                      DB: {health.database}
                    </span>
                    <span
                      className="rounded-full border px-2.5 py-1"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      {health.stack}
                    </span>
                  </div>
                )}
              </div>

              <div
                className="rounded-xl border p-6"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <h3 className="mb-3 text-sm font-semibold">{t('dashboard.harnessesTitle')}</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(health?.harnesses ?? [
                    { id: 'claude-code', name: 'Claude Code', engine: 'rust-agent-runtime', supportsWorktrees: true, supportsCrossHarnessHandoff: true, status: 'ready' },
                    { id: 'codex', name: 'Codex', engine: 'rust-agent-runtime', supportsWorktrees: true, supportsCrossHarnessHandoff: true, status: 'ready' },
                    { id: 'pi', name: 'Pi', engine: 'rust-agent-runtime', supportsWorktrees: true, supportsCrossHarnessHandoff: true, status: 'ready' },
                    { id: 'acp', name: 'ACP Protocol', engine: 'rust-agent-runtime', supportsWorktrees: true, supportsCrossHarnessHandoff: true, status: 'ready' },
                    { id: 'agentscope', name: 'AgentScope Java', engine: 'spring-ai-2.1', supportsWorktrees: true, supportsCrossHarnessHandoff: true, status: 'ready' },
                  ]).map((h) => (
                    <div
                      key={h.id}
                      className="rounded-lg border p-3.5"
                      style={{
                        backgroundColor: 'var(--mo-bg-canvas)',
                        borderColor: 'var(--mo-border-default)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">{h.name}</span>
                        <span
                          className="rounded border px-1.5 py-0.5 text-[10px]"
                          style={{
                            backgroundColor: 'var(--mo-tone-accent-bg)',
                            borderColor: 'var(--mo-tone-accent-border)',
                            color: 'var(--mo-tone-accent-fg)',
                          }}
                        >
                          {h.status}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {h.id}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
        {toolkitOpen && (
          <Suspense fallback={null}>
            <DevToolkitModal
              open={toolkitOpen}
              restoreNonce={toolkitRestoreNonce}
              desktopSidebarCollapsed={desktopSidebarCollapsed}
              onToggleDesktopSidebar={onToggleDesktopSidebar}
              navigationKey={`${activeSection}:${activeSessionId ?? ''}`}
              onClose={() => setToolkitOpen(false)}
            />
          </Suspense>
        )}
      </div>
      {cmdOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal
            open={cmdOpen}
            onClose={() => setCmdOpen(false)}
            navItems={navItems}
            onSelectSection={onSelectSection}
            onNewChat={onNewChat}
            onStartCompanionChat={onStartCompanionChat}
          />
        </Suspense>
      )}
      {shortcutsOpen && (
        <Suspense fallback={null}>
          <ShortcutCheatSheetModal
            open={shortcutsOpen}
            onClose={() => setShortcutsOpen(false)}
          />
        </Suspense>
      )}
      {whatsNewOpen && (
        <Suspense fallback={null}>
          <WhatsNewModal
            open={whatsNewOpen}
            updateInfo={whatsNewUpdateInfo}
            initialScope={whatsNewScope}
            onClose={() => setWhatsNewOpen(false)}
          />
        </Suspense>
      )}
      <DeviceStatusModal onNavigateSection={(sec) => onSelectSection(sec)} />
      <NewDeviceArrivalToast />
      <ControlledBanner />
    </div>
  );
}
