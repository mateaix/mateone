import { useEffect, useState, type ReactNode } from 'react';
import {
  Bot,
  Brain,
  CalendarClock,
  Cpu,
  GitFork,
  GitPullRequest,
  Inbox,
  Laptop,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Puzzle,
  Search,
  Settings,
  Shield,
  Target,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { apiRequest, type AccountProfile } from '../lib/api';
import { sectionToPath, type NavSection } from '../lib/router';
import { CommandPaletteModal } from './CommandPaletteModal';
import { ThemeLanguageControls } from './ThemeLanguageControls';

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
  onSelectSection: (section: NavSection, sessionId?: string | null) => void;
  onNewChat?: () => void;
  fullBleed?: boolean;
  onSignOut: () => void;
  children?: ReactNode;
}

export function AppShell({
  profile,
  activeSection,
  onSelectSection,
  onNewChat,
  fullBleed = false,
  onSignOut,
  children,
}: AppShellProps) {
  const { t } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [health, setHealth] = useState<HealthSummary | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    apiRequest<HealthSummary>('/api/v1/health')
      .then(setHealth)
      .catch(() => {
        // tolerate backend offline during standalone frontend preview
      });
  }, []);

  const navItems: { id: NavSection; label: string; icon: typeof Inbox }[] = [
    { id: 'inbox', label: t('nav.inbox'), icon: Inbox },
    { id: 'chat', label: t('nav.chat'), icon: MessageSquare },
    { id: 'bots', label: t('nav.bots'), icon: Bot },
    { id: 'models', label: t('nav.models'), icon: Cpu },
    { id: 'devices', label: t('nav.devices'), icon: Laptop },
    { id: 'orca', label: t('nav.orca'), icon: Users },
    { id: 'prs', label: t('nav.prs'), icon: GitPullRequest },
    { id: 'scheduler', label: t('nav.scheduler'), icon: CalendarClock },
    { id: 'goals', label: t('nav.goals'), icon: Target },
    { id: 'memory', label: t('nav.memory'), icon: Brain },
    { id: 'im', label: t('nav.im'), icon: Bot },
    { id: 'skills', label: t('nav.skills'), icon: Puzzle },
    { id: 'workflows', label: t('nav.workflows'), icon: GitFork },
    { id: 'admin', label: t('nav.admin'), icon: Shield },
    { id: 'settings', label: t('nav.settings'), icon: Settings },
  ];

  const activeNavLabel = navItems.find((i) => i.id === activeSection)?.label ?? activeSection;

  useEffect(() => {
    document.title = `${activeNavLabel} · ${t('app.title')}`;
  }, [activeNavLabel, t]);

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div
        className="flex h-12 shrink-0 items-center justify-between border-b px-3"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          >
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-sm font-semibold">{t('app.title')}</div>
            <div className="truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {profile.skipLoginLocal ? t('auth.localBadge') : profile.username}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="mo-hover rounded p-1 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
        <button
          type="button"
          onClick={() => {
            if (onNewChat) {
              onNewChat();
            } else {
              onSelectSection('chat');
            }
            setMobileMenuOpen(false);
          }}
          className="mo-hover mb-3 flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium shadow-2xs"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-composer-border)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span>{t('chat.newChat')}</span>
        </button>

        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeSection;
            const href = sectionToPath(item.id);
            return (
              <a
                key={item.id}
                href={href}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    onSelectSection(item.id);
                    setMobileMenuOpen(false);
                  }
                }}
                aria-current={active ? 'page' : undefined}
                className={`flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-medium transition-colors ${
                  active ? '' : 'mo-hover'
                }`}
                style={{
                  backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                }}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </a>
            );
          })}
        </nav>
      </div>

      <div
        className="shrink-0 space-y-1.5 border-t px-2.5 py-2.5"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <div className="truncate px-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {(profile.displayName === 'Local Mode' ? t('auth.localBadge') : profile.displayName)} ·{' '}
          {t('auth.deviceCount').replace('{count}', String(profile.devices.length))}
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="mo-hover flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-xs"
          style={{ color: 'var(--mo-fg-secondary)' }}
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" />
          <span>{t('auth.signOut')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="flex h-screen overflow-hidden"
      style={{ backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
    >
      {/* Desktop Left Sidebar */}
      <aside
        className="hidden w-60 shrink-0 border-r lg:block"
        style={{
          backgroundColor: 'var(--mo-bg-sidebar)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        {sidebarContent}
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
            {sidebarContent}
          </aside>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="flex h-12 shrink-0 items-center justify-between border-b px-4"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="mo-hover rounded-lg border p-1.5 lg:hidden"
              style={{ borderColor: 'var(--mo-border-default)' }}
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="truncate text-sm font-semibold">
              {activeNavLabel}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="mo-hover hidden h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-[11px] sm:inline-flex"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
                color: 'var(--mo-fg-muted)',
              }}
              title="⌘K"
            >
              <Search className="h-3 w-3" />
              <span>{t('cmd.openPalette')}</span>
              <kbd className="rounded px-1 text-[10px] opacity-80">⌘K</kbd>
            </button>
            <ThemeLanguageControls />
          </div>
        </header>

        <main className={fullBleed ? 'min-h-0 flex-1 overflow-hidden' : 'flex-1 overflow-y-auto p-6'}>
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
                    <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-400">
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
                        <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] text-blue-400">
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
      </div>
      <CommandPaletteModal
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        navItems={navItems}
        onSelectSection={onSelectSection}
        onNewChat={onNewChat}
      />
    </div>
  );
}
