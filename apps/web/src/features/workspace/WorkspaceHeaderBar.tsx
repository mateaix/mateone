import type { ReactNode } from 'react';
import { Activity, ArrowRightCircle, Keyboard, KeyRound, LayoutGrid, Menu, PanelLeft, PanelRight, Search, Share2, Shuffle, Sparkles, Users } from 'lucide-react';
import { useI18n, type I18nParams } from '../../i18n';
import { ThemeLanguageControls } from '../../components/ThemeLanguageControls';
import { UiSelect } from '../../components/ui';
import {
  formatCompactTokens,
  formatUsdCost,
  type SessionTelemetrySummary,
} from './sessionTelemetry';
import { HARNESS_OPTIONS, buildSuggestionSets } from './workspaceTypes';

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
  activeHarness,
  onHandoff,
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
  return (
    <header
      className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-4"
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
        <UiSelect
          variant="outline-pill"
          ariaLabel="Agent Harness"
          minMenuWidth={156}
          value={activeHarness}
          onChange={onHandoff}
          options={HARNESS_OPTIONS.map((h) => ({ value: h.id, label: h.label }))}
        />
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {onOpenMonitor && (
          <button
            type="button"
            onClick={onOpenMonitor}
            className="mo-hover hidden h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2 font-mono text-[11px] whitespace-nowrap md:inline-flex"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
            title={t('workspace.tab.monitor')}
          >
            <Activity className="h-3 w-3 shrink-0" />
            <span>
              {telemetrySummary && telemetrySummary.totalTokens > 0
                ? `${formatCompactTokens(telemetrySummary.totalTokens)} tok · ${formatUsdCost(telemetrySummary.costUsd)}${telemetrySummary.savedUsd >= 0.0005 ? ` (${t('headerBar.savedCost', { amount: formatUsdCost(telemetrySummary.savedUsd).replace(/^\$/, '') })})` : ''} · ${telemetrySummary.contextPct}%`
                : t('workspace.tab.monitor')}
            </span>
          </button>
        )}
        {hasCompanion && onToggleGlance && (
          <button
            type="button"
            data-testid="header-toggle-glance"
            onClick={onToggleGlance}
            className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium whitespace-nowrap"
            style={{
              backgroundColor: glanceOpen ? 'var(--mo-bg-elevated)' : 'transparent',
              color: glanceOpen ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
            }}
            title={t('headerBar.atAGlance')}
          >
            <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
          </button>
        )}
        {onOpenContinueHandoff && (
          <button
            type="button"
            data-testid="header-continue-handoff"
            onClick={onOpenContinueHandoff}
            className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium whitespace-nowrap"
            style={{ color: 'var(--mo-fg-muted)' }}
            title={t('workspace.handoff.headerBtn')}
          >
            <ArrowRightCircle className="h-3.5 w-3.5 shrink-0" />
          </button>
        )}
        {onOpenInputHandoff && (
          <button
            type="button"
            data-testid="header-input-handoff"
            onClick={onOpenInputHandoff}
            className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium whitespace-nowrap"
            style={{ color: 'var(--mo-fg-muted)' }}
            title={t('headerBar.zeroLeakHandoff')}
          >
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
          </button>
        )}
        {onToggleCollab && (
          <button
            type="button"
            data-testid="header-toggle-collab"
            onClick={onToggleCollab}
            className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium whitespace-nowrap"
            style={{
              backgroundColor: collabOpen ? 'var(--mo-bg-elevated)' : 'transparent',
              color: collabOpen ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
            }}
            title={t('headerBar.collabTeam')}
          >
            <Users className="h-3.5 w-3.5 shrink-0" />
          </button>
        )}
        {hasMessages && (
          <>
            <button
              type="button"
              data-testid="header-share-select"
              onClick={() => window.dispatchEvent(new CustomEvent('mateone:toggle-share-select'))}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium whitespace-nowrap"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('shareSelect.toggleTitle')}
              aria-label={t('shareSelect.toggleTitle')}
            >
              <Share2 className="h-3.5 w-3.5 shrink-0" />
            </button>
            <button
              type="button"
              data-testid="header-find-in-chat"
              onClick={() => window.dispatchEvent(new CustomEvent('mateone:open-chat-find'))}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium whitespace-nowrap"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('chat.findTitle')}
              aria-label={t('chat.findTitle')}
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
            </button>
          </>
        )}
        <button
          type="button"
          data-testid="header-open-shortcuts"
          onClick={() => window.dispatchEvent(new CustomEvent('mateone:open-shortcuts'))}
          className="mo-hover hidden h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium whitespace-nowrap sm:inline-flex"
          style={{ color: 'var(--mo-fg-muted)' }}
          title={t('shortcuts.openTitle')}
          aria-label={t('shortcuts.openTitle')}
        >
          <Keyboard className="h-3.5 w-3.5 shrink-0" />
        </button>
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
        <ThemeLanguageControls variant="icon" />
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
  const { t } = useI18n();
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

        <div className="mt-5 w-full">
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

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onFocusConnectCommand}
              className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Sparkles
                className="h-3 w-3"
                style={{ color: 'var(--mo-fg-secondary)' }}
              />
              <span>{t('headerBar.heroShortcutHint')}</span>
            </button>
            <button
              type="button"
              onClick={onShuffleSuggestions}
              className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px]"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <Shuffle className="h-3 w-3" />
              <span>{t('newChat.shuffle')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
