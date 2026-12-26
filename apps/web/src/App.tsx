import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { I18nProvider } from './i18n';
import { ThemeProvider } from './theme';
import { apiRequest, clearStoredAuthTokens, getStoredToken, type AccountProfile } from './lib/api';
import {
  reportLocalFinOpsTelemetryIfNeeded,
  syncDesktopRuntimePorts,
  syncEnterpriseGovernanceIfNeeded,
} from './lib/enterpriseSync';
import { startEnterpriseEventStream } from './lib/enterpriseEventStream';
import { shouldUseLocalWorkspaceStore } from './lib/localWorkspaceStore';
import {
  isSettingsSection,
  parseSectionFromPath,
  parseSessionIdFromSearch,
  sectionToPath,
  type NavSection,
} from './lib/router';
import { AuthView, buildLocalOfflineProfile } from './components/AuthView';
import { getConnectionConfig, saveConnectionConfig } from './lib/connection';
import { AppShell } from './components/AppShell';
import type { SidebarBotSummary } from './components/UnifiedSidebar';
import { WorkspaceIdeView } from './features/workspace/WorkspaceIdeView';
import { InlineProjectCreateHost } from './features/workspace/InlineProjectCreateHost';
import { findCompanionIdForDmSession } from './features/bots/companionUxStore';
import { resolveCompanionResumeSessionId } from './features/bots/companionHistory';
import { clearActiveWorkspaceToPureChat, hydrateDiscoveredProjects } from './features/projects/projectsStore';
import { hydrateAppsStateFromRuntime } from './features/apps/appsStore';
import { LAUNCH_APPS_IN_CHAT_EVENT } from './features/apps/AppDraftChatCard';
import { writeDraftStorage } from './features/workspace/workspaceTypes';

const AdminConsoleView = lazy(() =>
  import('./features/admin/AdminConsoleView').then((m) => ({ default: m.AdminConsoleView })),
);
const AppsView = lazy(() =>
  import('./features/apps/AppsView').then((m) => ({ default: m.AppsView })),
);
const ProjectsView = lazy(() =>
  import('./features/projects/ProjectsView').then((m) => ({ default: m.ProjectsView })),
);
const BotsView = lazy(() =>
  import('./features/bots/BotsView').then((m) => ({ default: m.BotsView })),
);
const DevicesView = lazy(() =>
  import('./features/devices/DevicesView').then((m) => ({ default: m.DevicesView })),
);
const GoalsView = lazy(() =>
  import('./features/goals/GoalsView').then((m) => ({ default: m.GoalsView })),
);
const ImHubView = lazy(() =>
  import('./features/im/ImHubView').then((m) => ({ default: m.ImHubView })),
);
const InboxWorkspaceView = lazy(() =>
  import('./features/inbox/InboxWorkspaceView').then((m) => ({ default: m.InboxWorkspaceView })),
);
const SkillHubView = lazy(() =>
  import('./features/marketplace/SkillHubView').then((m) => ({ default: m.SkillHubView })),
);
const MemoryView = lazy(() =>
  import('./features/memory/MemoryView').then((m) => ({ default: m.MemoryView })),
);
const ModelsView = lazy(() =>
  import('./features/models/ModelsView').then((m) => ({ default: m.ModelsView })),
);
const OrcaTeamsView = lazy(() =>
  import('./features/orca/OrcaTeamsView').then((m) => ({ default: m.OrcaTeamsView })),
);
const PrTrackerView = lazy(() =>
  import('./features/pr/PrTrackerView').then((m) => ({ default: m.PrTrackerView })),
);
const SchedulerView = lazy(() =>
  import('./features/scheduler/SchedulerView').then((m) => ({ default: m.SchedulerView })),
);
const SettingsView = lazy(() =>
  import('./features/settings/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const WorkflowDagView = lazy(() =>
  import('./features/workflow/WorkflowDagView').then((m) => ({ default: m.WorkflowDagView })),
);

interface ErrorBoundaryProps {
  section: NavSection;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

class SectionErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Error rendering section "${this.props.section}":`, error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-2xl rounded-xl border border-red-500/40 bg-red-500/10 p-5 text-xs text-red-400">
          <div className="font-semibold">View failed to render ({this.props.section})</div>
          <p className="mt-1 opacity-90">{this.state.error.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

function WorkspaceRoot() {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [checking, setChecking] = useState(true);
  const requestedLocalModeRef = useRef(
    typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('mode') === 'local',
  );
  const [section, setSection] = useState<NavSection>(() => parseSectionFromPath(window.location.pathname));
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() =>
    parseSessionIdFromSearch(window.location.search),
  );
  const [lastMainSection, setLastMainSection] = useState<NavSection>(() => {
    const initial = parseSectionFromPath(window.location.pathname);
    return isSettingsSection(initial) ? 'chat' : initial;
  });
  const [sessionsRefreshKey, setSessionsRefreshKey] = useState(0);
  const [newChatNonce, setNewChatNonce] = useState(0);
  const [prefillDraft, setPrefillDraft] = useState<{ text: string; nonce: number } | null>(null);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedCompanion, setSelectedCompanion] = useState<SidebarBotSummary | null>(null);

  const bumpSessions = useCallback(() => {
    setSessionsRefreshKey((n) => n + 1);
  }, []);

  useEffect(() => {
    const initialSection = parseSectionFromPath(window.location.pathname);
    const initialSession = parseSessionIdFromSearch(window.location.search);
    const normalizedPath =
      (initialSection === 'bots' && window.location.pathname === '/bots') ||
      (initialSection === 'admin' && window.location.pathname === '/admin') ||
      (initialSection === 'models' && window.location.pathname === '/models')
        ? `${window.location.pathname}${window.location.search}`
        : sectionToPath(initialSection, initialSession);
    if (window.location.pathname + window.location.search !== normalizedPath) {
      window.history.replaceState({ section: initialSection, sessionId: initialSession }, '', normalizedPath);
    }
    const handlePopState = () => {
      const nextSec = parseSectionFromPath(window.location.pathname);
      setSection(nextSec);
      if (!isSettingsSection(nextSec)) {
        setLastMainSection(nextSec);
      }
      setActiveSessionId(parseSessionIdFromSearch(window.location.search));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        const tag = (document.activeElement?.tagName ?? '').toLowerCase();
        if (tag !== 'input' && tag !== 'textarea') {
          e.preventDefault();
          setDesktopSidebarCollapsed((v) => !v);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const navigateSection = useCallback((next: NavSection, sessionId?: string | null, queryStr?: string) => {
    setSection(next);
    if (!isSettingsSection(next)) {
      setLastMainSection(next);
    }
    if (sessionId !== undefined) {
      setActiveSessionId(sessionId);
    }
    if (next !== 'chat') {
      setSelectedCompanion(null);
    } else if (sessionId !== undefined && sessionId !== null) {
      const ownerBotId = findCompanionIdForDmSession(sessionId);
      setSelectedCompanion((prev) => (prev && prev.id === ownerBotId ? prev : null));
    }
    const targetSession = sessionId !== undefined ? sessionId : (next === 'chat' ? activeSessionId : null);
    const basePath = sectionToPath(next, targetSession);
    const nextPath = queryStr ? `${basePath}${basePath.includes('?') ? '&' : '?'}${queryStr}` : basePath;
    if (window.location.pathname + window.location.search !== nextPath) {
      window.history.pushState({ section: next, sessionId: targetSession }, '', nextPath);
      if (next === 'bots') {
        window.dispatchEvent(new Event('mateone:bots-route'));
      } else if (next === 'orca') {
        window.dispatchEvent(new Event('mateone:orca-route'));
      }
    }
  }, [activeSessionId]);

  const handleStartCompanionChat = useCallback(
    (bot: SidebarBotSummary, initialPrompt?: string, opts?: { forceNew?: boolean }) => {
      setSelectedCompanion(bot);
      if (initialPrompt?.trim()) {
        setPrefillDraft({ text: initialPrompt.trim(), nonce: Date.now() });
      }
      const resumeSessionId = opts?.forceNew ? null : resolveCompanionResumeSessionId(bot);
      setSection('chat');
      setLastMainSection('chat');
      setActiveSessionId(resumeSessionId);
      const nextPath = sectionToPath('chat', resumeSessionId);
      if (window.location.pathname + window.location.search !== nextPath) {
        window.history.pushState({ section: 'chat', sessionId: resumeSessionId }, '', nextPath);
      }
    },
    [],
  );

  useEffect(() => {
    const cfg = getConnectionConfig();
    if (requestedLocalModeRef.current) {
      if (cfg.mode !== 'local') {
        saveConnectionConfig({ mode: 'local' });
      }
      setProfile(buildLocalOfflineProfile());
      setChecking(false);
      return;
    }

    const token = getStoredToken();
    if (!token) {
      if (cfg.mode === 'local') {
        setProfile(buildLocalOfflineProfile());
      }
      setChecking(false);
      return;
    }
    void syncDesktopRuntimePorts();
    apiRequest<AccountProfile>('/api/v1/auth/me')
      .then((p) => {
        setProfile(p);
        void syncEnterpriseGovernanceIfNeeded();
        void reportLocalFinOpsTelemetryIfNeeded();
      })
      .catch(() => {
        if (cfg.mode === 'local') {
          setProfile(buildLocalOfflineProfile());
        } else {
          clearStoredAuthTokens();
        }
      })
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (!profile) return;
    void hydrateDiscoveredProjects();
    void hydrateAppsStateFromRuntime();
  }, [profile]);

  useEffect(() => {
    const onRefreshed = (ev: Event) => {
      const nextProfile = (ev as CustomEvent<AccountProfile>).detail;
      if (nextProfile?.id) {
        setProfile(nextProfile);
      }
    };
    const onExpired = () => {
      if (getConnectionConfig().mode === 'backend') {
        setProfile(null);
      }
    };
    window.addEventListener('mateone:auth-refreshed', onRefreshed);
    window.addEventListener('mateone:auth-expired', onExpired);
    return () => {
      window.removeEventListener('mateone:auth-refreshed', onRefreshed);
      window.removeEventListener('mateone:auth-expired', onExpired);
    };
  }, []);

  const launchAppsInFreshChat = useCallback((req: { appIds: string[]; starterPrompt?: string }) => {
    setSelectedCompanion(null);
    if (req.starterPrompt?.trim()) {
      setPrefillDraft({ text: req.starterPrompt.trim(), nonce: Date.now() });
    } else {
      writeDraftStorage(null, '');
      setPrefillDraft(null);
    }
    setNewChatNonce((n) => n + 1);
    setSection('chat');
    setLastMainSection('chat');
    setActiveSessionId(null);
    const qs = new URLSearchParams();
    if (req.appIds.length > 0) qs.set('apps', req.appIds.join(','));
    const nextUrl = qs.toString() ? `/chat?${qs.toString()}` : '/chat';
    window.history.pushState({ section: 'chat', sessionId: null }, '', nextUrl);
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('mateone:attach-context', { detail: { appIds: req.appIds } }));
    }, 60);
  }, []);

  useEffect(() => {
    const onLaunch = (ev: Event) => {
      const detail = (ev as CustomEvent<{ appIds?: string[]; starterPrompt?: string }>).detail;
      if (!detail?.appIds?.length) return;
      launchAppsInFreshChat({ appIds: detail.appIds, starterPrompt: detail.starterPrompt });
    };
    window.addEventListener(LAUNCH_APPS_IN_CHAT_EVENT, onLaunch);
    return () => window.removeEventListener(LAUNCH_APPS_IN_CHAT_EVENT, onLaunch);
  }, [launchAppsInFreshChat]);

  useEffect(() => {
    if (!profile || shouldUseLocalWorkspaceStore() || !getStoredToken()) {
      return;
    }
    return startEnterpriseEventStream();
  }, [profile]);

  if (checking) {
    return (
      <div
        className="flex h-screen items-center justify-center text-sm"
        style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-muted)' }}
      >
        Loading MateOne...
      </div>
    );
  }

  if (!profile) {
    return (
      <AuthView
        onAuthenticated={(p) => {
          setProfile(p);
          void syncDesktopRuntimePorts();
          void syncEnterpriseGovernanceIfNeeded();
          void reportLocalFinOpsTelemetryIfNeeded();
        }}
      />
    );
  }

  const activeView =
    section === 'apps' ? (
      <AppsView
        onLaunchAppsInChat={launchAppsInFreshChat}
        onCreateCustomAppInChat={(opts) => {
          clearActiveWorkspaceToPureChat();
          setSelectedCompanion(null);
          const isZh = (localStorage.getItem('mateone.locale') || navigator.language || '').toLowerCase().startsWith('zh');
          const fork = opts?.forkFromApp;
          if (fork) {
            setPrefillDraft({
              text: isZh
                ? `请基于「${fork.nameZh}」帮我定制一个专属应用，我想调整为：`
                : `Help me customize a new app based on "${fork.nameEn}". I want to tailor it for: `,
              nonce: Date.now(),
            });
          } else {
            writeDraftStorage(null, '');
            setPrefillDraft(null);
          }
          setNewChatNonce((n) => n + 1);
          setSection('chat');
          setLastMainSection('chat');
          setActiveSessionId(null);
          window.history.pushState({ section: 'chat', sessionId: null }, '', '/chat');
          setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('mateone:attach-context', {
                detail: {
                  skillSlug: 'app-creator',
                  appIds: fork ? [fork.id] : undefined,
                },
              }),
            );
          }, 60);
        }}
        onStartCompanionChat={handleStartCompanionChat}
        onOpenAdvancedSkills={(target) => {
          const qs = new URLSearchParams();
          if (typeof target === 'string' && target) {
            qs.set('plugin', target);
          } else if (target && typeof target === 'object') {
            if (target.tab) qs.set('tab', target.tab);
            if (target.pluginId) qs.set('plugin', target.pluginId);
            if (target.skillSlug) qs.set('skill', target.skillSlug);
            if (target.mcpTool) qs.set('tool', target.mcpTool);
          }
          navigateSection('skills', null, qs.toString() || undefined);
        }}
      />
    ) : section === 'projects' ? (
      <ProjectsView
        onOpenScheduler={() => navigateSection('scheduler')}
        onOpenProjectInWorkspace={(_project, opts) => {
          setSelectedCompanion(null);
          setNewChatNonce((n) => n + 1);
          if (opts?.starterPrompt?.trim()) {
            setPrefillDraft({ text: opts.starterPrompt.trim(), nonce: Date.now() });
          } else {
            setPrefillDraft(null);
          }
          setSection('chat');
          setLastMainSection('chat');
          setActiveSessionId(null);
          const qs = new URLSearchParams();
          if (opts?.appIds?.length) qs.set('apps', opts.appIds.join(','));
          const nextUrl = qs.toString() ? `/chat?${qs.toString()}` : '/chat';
          window.history.pushState({ section: 'chat', sessionId: null }, '', nextUrl);
          if (opts?.appIds?.length) {
            const appIds = opts.appIds;
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('mateone:attach-context', { detail: { appIds } }));
            }, 60);
          }
        }}
      />
    ) : section === 'models' ? (
      <ModelsView onOpenSession={(sid) => navigateSection('chat', sid)} />
    ) : section === 'bots' ? (
      <BotsView
        onStartCompanionChat={handleStartCompanionChat}
        onOpenSession={(sid) => navigateSection('chat', sid)}
      />
    ) : section === 'devices' ? (
      <DevicesView />
    ) : section === 'orca' ? (
      <OrcaTeamsView onOpenSession={(sid) => navigateSection('chat', sid)} />
    ) : section === 'prs' ? (
      <PrTrackerView />
    ) : section === 'scheduler' ? (
      <SchedulerView onOpenSession={(sid) => navigateSection('chat', sid)} />
    ) : section === 'goals' ? (
      <GoalsView />
    ) : section === 'memory' ? (
      <MemoryView />
    ) : section === 'im' ? (
      <ImHubView />
    ) : section === 'skills' ? (
      <SkillHubView
        onLaunchAppInChat={(app) => launchAppsInFreshChat({ appIds: [app.id] })}
        onLaunchInChat={(params) => {
          const qs = new URLSearchParams(window.location.search);
          if (params.skillSlug) qs.set('skill', params.skillSlug);
          if (params.mcpTool) qs.set('mcp', params.mcpTool);
          if (params.mcpServerId) qs.set('mcp', params.mcpServerId);
          setSection('chat');
          setActiveSessionId(null);
          window.history.pushState(null, '', `/chat?${qs.toString()}`);
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('mateone:attach-context', { detail: params }));
          }, 60);
        }}
      />
    ) : section === 'workflows' ? (
      <WorkflowDagView />
    ) : section === 'admin' ? (
      <AdminConsoleView />
    ) : section === 'settings' ? (
      <SettingsView />
    ) : section === 'chat' ? (
      <WorkspaceIdeView
        initialSessionId={activeSessionId}
        newChatNonce={newChatNonce}
        prefillDraft={prefillDraft}
        sessionsRefreshKey={sessionsRefreshKey}
        onSessionsMutated={bumpSessions}
        desktopSidebarCollapsed={desktopSidebarCollapsed}
        onToggleDesktopSidebar={() => setDesktopSidebarCollapsed((v) => !v)}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        selectedCompanion={selectedCompanion}
        onClearCompanion={() => setSelectedCompanion(null)}
        onStartCompanionChat={handleStartCompanionChat}
        onOpenSession={(sid) => navigateSection('chat', sid)}
        onNavigateSection={(sec) => navigateSection(sec)}
        onOpenBotSettings={(botId) => navigateSection('bots', null, `edit=${encodeURIComponent(botId)}`)}
        onOpenOrcaTeam={(params) => {
          const qs = new URLSearchParams();
          if (params.teamId) qs.set('team', params.teamId);
          if (params.newTitle) qs.set('newTitle', params.newTitle);
          if (params.sessionId) qs.set('session', params.sessionId);
          navigateSection('orca', null, qs.toString());
        }}
        onSessionChange={(sid) => {
          setActiveSessionId(sid);
          const path = sectionToPath('chat', sid);
          if (window.location.pathname + window.location.search !== path) {
            window.history.replaceState({ section: 'chat', sessionId: sid }, '', path);
          }
        }}
      />
    ) : section === 'inbox' ? (
      <InboxWorkspaceView onOpenInWorkspace={(sid) => navigateSection('chat', sid)} />
    ) : undefined;

  return (
    <AppShell
      profile={profile}
      activeSection={section}
      activeSessionId={activeSessionId}
      sessionsRefreshKey={sessionsRefreshKey}
      onSessionsMutated={bumpSessions}
      desktopSidebarCollapsed={desktopSidebarCollapsed}
      onToggleDesktopSidebar={() => setDesktopSidebarCollapsed((v) => !v)}
      mobileMenuOpen={mobileMenuOpen}
      onMobileMenuOpenChange={setMobileMenuOpen}
      onSelectSection={navigateSection}
      onNewChat={() => {
        setPrefillDraft(null);
        setNewChatNonce((n) => n + 1);
        setSelectedCompanion(null);
        navigateSection('chat', null);
      }}
      onQuickCreateTask={() => {
        setSelectedCompanion(null);
        setNewChatNonce((n) => n + 1);
        setPrefillDraft({ text: '/task ', nonce: Date.now() });
        navigateSection('chat', null);
      }}
      onStartCompanionChat={handleStartCompanionChat}
      onExitSettings={() =>
        navigateSection(lastMainSection, lastMainSection === 'chat' ? activeSessionId : null)
      }
      hideTopHeader={section === 'chat'}
      fullBleed={section === 'chat'}
      onSignOut={() => {
        clearStoredAuthTokens();
        setProfile(null);
      }}
    >
      <SectionErrorBoundary key={section} section={section}>
        <Suspense
          fallback={
            <div
              className="flex h-64 items-center justify-center text-xs"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              Loading...
            </div>
          }
        >
          {activeView}
        </Suspense>
      </SectionErrorBoundary>
      <InlineProjectCreateHost />
    </AppShell>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <WorkspaceRoot />
      </I18nProvider>
    </ThemeProvider>
  );
}
