import { Component, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { I18nProvider } from './i18n';
import { ThemeProvider } from './theme';
import { apiRequest, getStoredToken, setStoredToken, type AccountProfile } from './lib/api';
import { parseSectionFromPath, parseSessionIdFromSearch, sectionToPath, type NavSection } from './lib/router';
import { AuthView } from './components/AuthView';
import { AppShell } from './components/AppShell';
import { AdminConsoleView } from './features/admin/AdminConsoleView';
import { BotsView } from './features/bots/BotsView';
import { DevicesView } from './features/devices/DevicesView';
import { GoalsView } from './features/goals/GoalsView';
import { ImHubView } from './features/im/ImHubView';
import { InboxWorkspaceView } from './features/inbox/InboxWorkspaceView';
import { SkillHubView } from './features/marketplace/SkillHubView';
import { MemoryView } from './features/memory/MemoryView';
import { ModelsView } from './features/models/ModelsView';
import { OrcaTeamsView } from './features/orca/OrcaTeamsView';
import { PrTrackerView } from './features/pr/PrTrackerView';
import { SchedulerView } from './features/scheduler/SchedulerView';
import { SettingsView } from './features/settings/SettingsView';
import { WorkflowDagView } from './features/workflow/WorkflowDagView';
import { WorkspaceIdeView } from './features/workspace/WorkspaceIdeView';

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
  const [section, setSection] = useState<NavSection>(() => parseSectionFromPath(window.location.pathname));
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() =>
    parseSessionIdFromSearch(window.location.search),
  );

  useEffect(() => {
    const initialSection = parseSectionFromPath(window.location.pathname);
    const initialSession = parseSessionIdFromSearch(window.location.search);
    const normalizedPath = sectionToPath(initialSection, initialSession);
    if (window.location.pathname + window.location.search !== normalizedPath) {
      window.history.replaceState({ section: initialSection, sessionId: initialSession }, '', normalizedPath);
    }
    const handlePopState = () => {
      setSection(parseSectionFromPath(window.location.pathname));
      setActiveSessionId(parseSessionIdFromSearch(window.location.search));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateSection = useCallback((next: NavSection, sessionId?: string | null) => {
    setSection(next);
    if (sessionId !== undefined) {
      setActiveSessionId(sessionId);
    }
    const targetSession = sessionId !== undefined ? sessionId : (next === 'chat' ? activeSessionId : null);
    const nextPath = sectionToPath(next, targetSession);
    if (window.location.pathname + window.location.search !== nextPath) {
      window.history.pushState({ section: next, sessionId: targetSession }, '', nextPath);
    }
  }, [activeSessionId]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setChecking(false);
      return;
    }
    apiRequest<AccountProfile>('/api/v1/auth/me')
      .then(setProfile)
      .catch(() => setStoredToken(null))
      .finally(() => setChecking(false));
  }, []);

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
    return <AuthView onAuthenticated={setProfile} />;
  }

  const activeView =
    section === 'models' ? (
      <ModelsView />
    ) : section === 'bots' ? (
      <BotsView />
    ) : section === 'devices' ? (
      <DevicesView />
    ) : section === 'orca' ? (
      <OrcaTeamsView />
    ) : section === 'prs' ? (
      <PrTrackerView />
    ) : section === 'scheduler' ? (
      <SchedulerView />
    ) : section === 'goals' ? (
      <GoalsView />
    ) : section === 'memory' ? (
      <MemoryView />
    ) : section === 'im' ? (
      <ImHubView />
    ) : section === 'skills' ? (
      <SkillHubView />
    ) : section === 'workflows' ? (
      <WorkflowDagView />
    ) : section === 'admin' ? (
      <AdminConsoleView />
    ) : section === 'settings' ? (
      <SettingsView />
    ) : section === 'chat' ? (
      <WorkspaceIdeView
        initialSessionId={activeSessionId}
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
      onSelectSection={(next) => navigateSection(next)}
      onNewChat={() => navigateSection('chat', null)}
      fullBleed={section === 'chat'}
      onSignOut={() => {
        setStoredToken(null);
        setProfile(null);
      }}
    >
      <SectionErrorBoundary key={section} section={section}>
        {activeView}
      </SectionErrorBoundary>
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
