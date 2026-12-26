import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, FolderKanban, FolderPlus, LayoutGrid, Menu, PanelLeft, PanelRight, Shuffle, Sparkles } from 'lucide-react';
import { useI18n, type I18nParams } from '../../i18n';
import { DesktopWindowControls } from '../../components/DesktopWindowControls';
import { ThemeLanguageControls } from '../../components/ThemeLanguageControls';
import { getMainHeaderLeftPaddingClass, useDesktopChrome } from '../../lib/desktopChrome';
import {
  AppIconBadge,
  COMBO_COLOR_THEMES,
  ComboGroupBadge,
  getAppIconTheme,
} from '../apps/AppIconBadge';
import {
  buildCombinedAppPlaybook,
  getAppDisplayName,
  getAppTagline,
  resolveScenarioApps,
} from '../apps/appsCatalog';
import {
  WORKSPACE_PURE_CHAT_RESET_EVENT,
  WORKSPACE_SWITCH_ROOT_EVENT,
} from '../projects/projectsStore';
import { WorkspaceProjectPill } from '../projects/WorkspaceProjectPill';
import { isPureChatRoot } from './directoryBrowseAdapter';
import { dispatchOpenCreateProject } from './InlineProjectCreateHost';
import {
  DETACH_CONTEXT_EVENT,
  hexToRgba,
  resolveComboMetaForAppIds,
  type DetachContextEventDetail,
} from './ComposerAttachmentTray';
import { type SessionTelemetrySummary } from './sessionTelemetry';
import { WorkspaceHeaderMoreMenu } from './WorkspaceHeaderMoreMenu';
import { buildSuggestionSets, WORKSPACE_ROOT_STORAGE_KEY } from './workspaceTypes';

export interface WorkspaceHeaderBarProps {
  t?: (key: string, params?: I18nParams) => string;
  onOpenMobileMenu?: () => void;
  desktopSidebarCollapsed?: boolean;
  onToggleDesktopSidebar?: () => void;
  sessionTitle?: string | null;
  activeHarness: string;
  onHandoff: (harness: string) => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  telemetrySummary?: SessionTelemetrySummary | null;
  onOpenMonitor?: () => void;
  collabOpen?: boolean;
  onToggleCollab?: () => void;
  onOpenInputHandoff?: () => void;
  onOpenContinueHandoff?: () => void;
  hasCompanion?: boolean;
  hasMessages?: boolean;
  glanceOpen?: boolean;
  onToggleGlance?: () => void;
}

export function WorkspaceHeaderBar({
  onOpenMobileMenu,
  desktopSidebarCollapsed,
  onToggleDesktopSidebar,
  sessionTitle,
  inspectorOpen,
  onToggleInspector,
  telemetrySummary,
  onOpenMonitor,
  collabOpen,
  onToggleCollab,
  onOpenInputHandoff,
  onOpenContinueHandoff,
  hasCompanion,
  hasMessages,
  glanceOpen,
  onToggleGlance,
}: WorkspaceHeaderBarProps) {
  const { t } = useI18n();
  const chrome = useDesktopChrome();
  return (
    <header
      data-tauri-drag-region={chrome.dragRegion}
      data-testid="workspace-header-bar"
      className={`flex h-12 shrink-0 items-center justify-between gap-2 border-b pr-4 ${getMainHeaderLeftPaddingClass(chrome.isMacOverlay, Boolean(desktopSidebarCollapsed))}`}
      style={{
        backgroundColor: 'var(--mo-bg-canvas)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex min-w-0 items-center gap-2">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border lg:hidden"
            style={{ borderColor: 'var(--mo-border-default)' }}
            aria-label={t('headerBar.openNav')}
          >
            <Menu className="h-4 w-4" />
          </button>
        )}
        {desktopSidebarCollapsed && onToggleDesktopSidebar && (
          <button
            type="button"
            onClick={onToggleDesktopSidebar}
            className="mo-hover hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border lg:inline-flex"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
            title={t('sidebar.expand')}
            aria-label={t('sidebar.expand')}
          >
            <PanelLeft className="h-4 w-4" />
          </button>
        )}
        <span className="truncate text-sm font-medium">
          {sessionTitle || t('nav.newTask')}
        </span>
        <div data-tauri-drag-region="false" className="flex min-w-0 shrink-0 items-center">
          <WorkspaceProjectPill />
        </div>
      </div>

      <div data-tauri-drag-region="false" className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onToggleInspector}
          className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs font-medium leading-none whitespace-nowrap transition-colors"
          style={{
            backgroundColor: inspectorOpen ? 'var(--mo-bg-elevated)' : 'transparent',
            color: inspectorOpen ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
          }}
          title={t('chat.toggleInspector')}
        >
          <PanelRight className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden leading-none sm:inline">{t('chat.toggleInspector')}</span>
        </button>
        <WorkspaceHeaderMoreMenu
          telemetrySummary={telemetrySummary}
          onOpenMonitor={onOpenMonitor}
          collabOpen={collabOpen}
          onToggleCollab={onToggleCollab}
          onOpenInputHandoff={onOpenInputHandoff}
          onOpenContinueHandoff={onOpenContinueHandoff}
          hasCompanion={hasCompanion}
          hasMessages={hasMessages}
          glanceOpen={glanceOpen}
          onToggleGlance={onToggleGlance}
        />
        <ThemeLanguageControls variant="icon" />
        <DesktopWindowControls chrome={chrome} />
      </div>
    </header>
  );
}

export interface WorkspaceWelcomeHeroProps {
  t?: (key: string, params?: I18nParams) => string;
  isZh?: boolean;
  companionBannerNode?: ReactNode;
  composerNode: ReactNode;
  chatError: string | null;
  errorBannerNode: ReactNode;
  visibleSuggestions: ReturnType<typeof buildSuggestionSets>[number];
  onPickSuggestion: (prompt: string) => void;
  onFocusConnectCommand: () => void;
  onShuffleSuggestions: () => void;
}

export function WorkspaceWelcomeHero({
  companionBannerNode,
  composerNode,
  chatError,
  errorBannerNode,
  visibleSuggestions,
  onPickSuggestion,
  onFocusConnectCommand,
  onShuffleSuggestions,
}: WorkspaceWelcomeHeroProps) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const [launchedAppIds, setLaunchedAppIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    const raw = new URLSearchParams(window.location.search).get('apps');
    return raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : [];
  });
  const [creatorMode, setCreatorMode] = useState(false);
  const [heroWorkspaceRoot, setHeroWorkspaceRoot] = useState<string>(() => {
    if (typeof window === 'undefined') return '.';
    return window.localStorage.getItem(WORKSPACE_ROOT_STORAGE_KEY) || '.';
  });

  useEffect(() => {
    const onSwitchRoot = (ev: Event) => {
      const next = (ev as CustomEvent<{ rootPath?: string }>).detail?.rootPath?.trim();
      setHeroWorkspaceRoot(next || '.');
    };
    const onSynced = (ev: Event) => {
      const next = (ev as CustomEvent<{ rootPath?: string }>).detail?.rootPath?.trim();
      setHeroWorkspaceRoot(next || '.');
    };
    const onPure = () => setHeroWorkspaceRoot('.');
    window.addEventListener(WORKSPACE_SWITCH_ROOT_EVENT, onSwitchRoot);
    window.addEventListener('mateone:workspace-root-synced', onSynced);
    window.addEventListener(WORKSPACE_PURE_CHAT_RESET_EVENT, onPure);
    return () => {
      window.removeEventListener(WORKSPACE_SWITCH_ROOT_EVENT, onSwitchRoot);
      window.removeEventListener('mateone:workspace-root-synced', onSynced);
      window.removeEventListener(WORKSPACE_PURE_CHAT_RESET_EVENT, onPure);
    };
  }, []);

  useEffect(() => {
    const onAttach = (ev: Event) => {
      const detail = (ev as CustomEvent<{ appIds?: string[]; skillSlug?: string }>).detail;
      if (detail?.skillSlug === 'app-creator') {
        setCreatorMode(true);
        setLaunchedAppIds([]);
        return;
      }
      if (detail?.appIds && detail.appIds.length > 0) {
        setCreatorMode(false);
        setLaunchedAppIds(detail.appIds);
      }
    };
    const onDetach = (ev: Event) => {
      const detail = (ev as CustomEvent<DetachContextEventDetail>).detail;
      if (!detail) return;
      if (detail.clearScenario) {
        setCreatorMode(false);
        setLaunchedAppIds([]);
        return;
      }
      if (detail.key?.startsWith('app:')) {
        setLaunchedAppIds([]);
      }
      if (detail.key === 'skill:app-creator') {
        setCreatorMode(false);
      }
    };
    const onPop = () => {
      const raw = new URLSearchParams(window.location.search).get('apps');
      setLaunchedAppIds(raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : []);
      if (!raw) setCreatorMode(false);
    };
    window.addEventListener('mateone:attach-context', onAttach);
    window.addEventListener(DETACH_CONTEXT_EVENT, onDetach);
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('mateone:attach-context', onAttach);
      window.removeEventListener(DETACH_CONTEXT_EVENT, onDetach);
      window.removeEventListener('popstate', onPop);
    };
  }, []);

  const clearScenarioContext = () => {
    setCreatorMode(false);
    setLaunchedAppIds([]);
    if (typeof window !== 'undefined') {
      if (window.location.search.includes('apps=')) {
        const u = new URL(window.location.href);
        u.searchParams.delete('apps');
        window.history.replaceState({}, '', u.pathname + u.search + u.hash);
      }
      window.dispatchEvent(
        new CustomEvent<DetachContextEventDetail>(DETACH_CONTEXT_EVENT, {
          detail: { clearScenario: true },
        }),
      );
    }
  };

  const resolvedLaunchedApps = resolveScenarioApps(launchedAppIds);
  const activeLaunchedApp = resolvedLaunchedApps.length === 1 ? resolvedLaunchedApps[0] : null;
  const isComboLaunched = resolvedLaunchedApps.length > 1;
  const comboMeta = isComboLaunched
    ? resolveComboMetaForAppIds(resolvedLaunchedApps.map((a) => a.id), isZh)
    : null;
  const comboPlaybook = isComboLaunched
    ? buildCombinedAppPlaybook(resolvedLaunchedApps, isZh)
    : null;
  const comboTitle = comboMeta?.matchedName ?? comboPlaybook?.title ?? '';
  const comboSubtitle = comboMeta?.summary ?? comboPlaybook?.summary ?? '';
  const activeStarters = activeLaunchedApp
    ? (isZh ? activeLaunchedApp.starterPromptsZh : activeLaunchedApp.starterPromptsEn).slice(0, 3)
    : isComboLaunched
      ? Array.from(
          new Set(
            resolvedLaunchedApps
              .map((a) => (isZh ? a.starterPromptsZh[0] : a.starterPromptsEn[0]))
              .filter(Boolean),
          ),
        ).slice(0, 3)
      : [];
  const creatorStarters = isZh
    ? [
        '帮我做一个法务合同风险审查应用',
        '帮我做一个英文商务邮件润色应用',
        '帮我做一个小红书爆款封面与图文应用',
      ]
    : [
        'Build a contract risk review app',
        'Build an executive email polisher app',
        'Build a social post & cover headline app',
      ];
  const hasContextualStarters = Boolean(
    creatorMode || ((activeLaunchedApp || isComboLaunched) && activeStarters.length > 0),
  );
  const heroApps = resolveScenarioApps([
    'short-video',
    'product-manager',
    'full-stack-dev',
    'excel-studio',
    'ppt-studio',
  ]);
  const navigateToSection = (path: string) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 pb-10 pt-6">
      <div className="flex w-full max-w-[740px] flex-col items-center">
        <h1
          className="mb-6 text-center text-[26px] font-medium tracking-tight sm:text-[28px]"
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          {t('newChat.greeting')}
        </h1>

        {companionBannerNode}

        <div className="w-full">{composerNode}</div>

        {chatError && <div className="mt-3 w-full">{errorBannerNode}</div>}

        {!companionBannerNode && (
          <div className="mt-5 w-full">
            {creatorMode ? (
              <div data-testid="hero-app-creator-starters" className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <AppIconBadge icon="sparkles" color="amber" size="xs" />
                    <span className="truncate text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {t('hero.appCreatorTitle')}
                    </span>
                    <span className="hidden truncate text-[11px] sm:inline" style={{ color: 'var(--mo-fg-muted)' }}>
                      · {t('hero.appCreatorHint')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={clearScenarioContext}
                    className="mo-hover shrink-0 cursor-pointer rounded-full px-2 py-0.5 text-[11px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {t('common.clear')}
                  </button>
                </div>
                <div className="space-y-1.5">
                  {creatorStarters.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onPickSuggestion(prompt)}
                      className="mo-hover flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <span className="line-clamp-2 leading-relaxed">{prompt}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-50" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (activeLaunchedApp || isComboLaunched) && activeStarters.length > 0 ? (
              <div data-testid="hero-active-app-starters" className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex min-w-0 items-center gap-2">
                    {activeLaunchedApp ? (
                      <AppIconBadge icon={activeLaunchedApp.icon} color={activeLaunchedApp.color} size="xs" />
                    ) : (
                      <ComboGroupBadge color={comboMeta?.color ?? 'violet'} size="xs" />
                    )}
                    <span className="truncate text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {activeLaunchedApp ? getAppDisplayName(activeLaunchedApp, isZh) : comboTitle}
                    </span>
                    <span className="hidden truncate text-[11px] sm:inline" style={{ color: 'var(--mo-fg-muted)' }}>
                      · {activeLaunchedApp ? getAppTagline(activeLaunchedApp, isZh) : comboSubtitle}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={clearScenarioContext}
                    className="mo-hover shrink-0 cursor-pointer rounded-full px-2 py-0.5 text-[11px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {t('common.clear')}
                  </button>
                </div>
                <div className="space-y-1.5">
                  {activeStarters.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onPickSuggestion(prompt)}
                      className="mo-hover flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors"
                      style={{
                        backgroundColor: 'var(--mo-bg-surface)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <span className="line-clamp-2 leading-relaxed">{prompt}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-50" />
                    </button>
                  ))}
                </div>
                {isPureChatRoot(heroWorkspaceRoot) &&
                  resolvedLaunchedApps.some((a) => a.defaultProjectKind === 'code') && (
                    <div
                      data-testid="hero-pure-chat-code-hint"
                      className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px]"
                      style={{
                        backgroundColor: 'var(--mo-bg-elevated)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      <span className="min-w-0 truncate">{t('hero.codeAppNeedsProject')}</span>
                      <button
                        type="button"
                        data-testid="hero-create-project-btn"
                        onClick={() => dispatchOpenCreateProject({ appIds: launchedAppIds, initialKind: 'code' })}
                        className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-opacity hover:opacity-90"
                        style={{
                          backgroundColor: 'var(--mo-send-bg)',
                          color: 'var(--mo-send-fg)',
                        }}
                      >
                        <FolderPlus className="h-3 w-3 shrink-0" />
                        <span>{t('wsQuick.newProject')}</span>
                      </button>
                    </div>
                  )}
              </div>
            ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {visibleSuggestions.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onPickSuggestion(item.prompt)}
                    className="mo-hover flex w-full cursor-pointer items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left transition-colors"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <Icon
                      className="mt-0.5 h-4 w-4 shrink-0"
                      style={{ color: 'var(--mo-fg-secondary)' }}
                    />
                    <div className="min-w-0">
                      <div
                        className="text-xs font-medium"
                        style={{ color: 'var(--mo-fg-primary)' }}
                      >
                        {item.title}
                      </div>
                      <div
                        className="mt-0.5 line-clamp-1 text-[11px]"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        {item.desc}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={onFocusConnectCommand}
                className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px]"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <Sparkles className="h-3 w-3 shrink-0" />
                <span>{t('headerBar.heroShortcutHint')}</span>
              </button>
              {!hasContextualStarters && (
                <button
                  type="button"
                  onClick={onShuffleSuggestions}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px]"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  <Shuffle className="h-3 w-3" />
                  <span>{t('newChat.shuffle')}</span>
                </button>
              )}
            </div>

            <div
              data-testid="hero-quick-apps-strip"
              className="mt-3 flex flex-wrap items-center justify-center gap-1.5 border-t pt-3"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              {heroApps.map((app) => {
                const isActive = launchedAppIds.includes(app.id);
                const appAccent = getAppIconTheme(app.icon, app.color).mid;
                const comboAccent = comboMeta ? COMBO_COLOR_THEMES[comboMeta.color].mid : appAccent;
                const pillAccent = isComboLaunched ? comboAccent : appAccent;
                return (
                  <button
                    key={app.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent('mateone:attach-context', { detail: { appIds: [app.id] } }),
                      )
                    }
                    className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border pl-1.5 pr-2.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                      isActive ? '' : 'mo-hover'
                    }`}
                    style={{
                      backgroundColor: isActive ? hexToRgba(pillAccent, 0.12) : 'var(--mo-bg-surface)',
                      borderColor: isActive ? hexToRgba(pillAccent, 0.42) : 'var(--mo-border-default)',
                      color: isActive ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    <AppIconBadge icon={app.icon} color={app.color} size="xs" />
                    <span>{getAppDisplayName(app, isZh)}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => navigateToSection('/apps')}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <LayoutGrid className="h-3 w-3" />
                <span>{t('hero.allApps')}</span>
              </button>
              <button
                type="button"
                onClick={() => navigateToSection('/projects')}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <FolderKanban className="h-3 w-3" />
                <span>{t('hero.manageProjects')}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
