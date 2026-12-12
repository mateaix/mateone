import { useEffect, useState } from 'react';
import { I18nProvider } from './i18n';
import { ThemeProvider } from './theme';
import { apiRequest, getStoredToken, setStoredToken, type AccountProfile } from './lib/api';
import { AuthView } from './components/AuthView';
import { AppShell, type NavSection } from './components/AppShell';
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

function WorkspaceRoot() {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [checking, setChecking] = useState(true);
  const [section, setSection] = useState<NavSection>('inbox');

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

  return (
    <AppShell
      profile={profile}
      activeSection={section}
      onSelectSection={setSection}
      onSignOut={() => {
        setStoredToken(null);
        setProfile(null);
      }}
    >
      {section === 'models' ? (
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
      ) : section === 'inbox' || section === 'chat' ? (
        <InboxWorkspaceView />
      ) : undefined}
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
