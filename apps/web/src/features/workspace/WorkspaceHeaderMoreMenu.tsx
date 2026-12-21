import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRightCircle,
  Keyboard,
  KeyRound,
  LayoutGrid,
  MoreHorizontal,
  Search,
  Share2,
  Users,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  formatCompactTokens,
  formatUsdCost,
  type SessionTelemetrySummary,
} from './sessionTelemetry';

export interface WorkspaceHeaderMoreMenuProps {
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

export function WorkspaceHeaderMoreMenu({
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
}: WorkspaceHeaderMoreMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const hasActivePanel = Boolean(collabOpen || glanceOpen);
  const hasChatSection = Boolean(hasMessages || onOpenContinueHandoff);
  const hasWorkspaceSection = Boolean(
    onOpenMonitor || onToggleCollab || (hasCompanion && onToggleGlance) || onOpenInputHandoff,
  );

  const runAction = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  const usageBadge =
    telemetrySummary && telemetrySummary.totalTokens > 0
      ? `${formatCompactTokens(telemetrySummary.totalTokens)} · ${formatUsdCost(telemetrySummary.costUsd)}`
      : null;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="header-more-menu-btn"
        aria-expanded={open}
        aria-label={t('headerBar.moreTools')}
        title={t('headerBar.moreTools')}
        onClick={() => setOpen((v) => !v)}
        className="mo-hover relative inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors"
        style={{
          backgroundColor: open || hasActivePanel ? 'var(--mo-bg-elevated)' : 'transparent',
          color: open || hasActivePanel ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
        }}
      >
        <MoreHorizontal className="h-4 w-4 shrink-0" />
        {hasActivePanel && (
          <span
            className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          />
        )}
      </button>

      {open && (
        <div
          data-testid="header-more-menu"
          role="menu"
          className="mo-popover-panel absolute top-full right-0 z-50 mt-1.5 w-60 rounded-xl p-1.5 text-xs shadow-xl"
        >
          {hasChatSection && (
            <div className="space-y-0.5 pb-1.5">
              <div
                className="px-2 py-1 text-[10px] font-medium"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {t('headerBar.groupChat')}
              </div>
              {hasMessages && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="header-find-in-chat"
                    onClick={() =>
                      runAction(() => window.dispatchEvent(new CustomEvent('mateone:open-chat-find')))
                    }
                    className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span className="truncate">{t('chat.findTitle')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="header-share-select"
                    onClick={() =>
                      runAction(() => window.dispatchEvent(new CustomEvent('mateone:toggle-share-select')))
                    }
                    className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  >
                    <Share2 className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span className="truncate">{t('shareSelect.toggleTitle')}</span>
                  </button>
                </>
              )}
              {onOpenContinueHandoff && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="header-continue-handoff"
                  onClick={() => runAction(onOpenContinueHandoff)}
                  className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                  style={{ color: 'var(--mo-fg-primary)' }}
                >
                  <ArrowRightCircle className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  <span className="truncate">{t('workspace.handoff.headerBtn')}</span>
                </button>
              )}
            </div>
          )}

          {hasChatSection && hasWorkspaceSection && (
            <div className="my-1 border-t" style={{ borderColor: 'var(--mo-border-default)' }} />
          )}

          {hasWorkspaceSection && (
            <div className="space-y-0.5 pb-1">
              <div
                className="px-2 py-1 text-[10px] font-medium"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {t('headerBar.groupWorkspace')}
              </div>
              {onOpenMonitor && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAction(onOpenMonitor)}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left"
                  style={{ color: 'var(--mo-fg-primary)' }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Activity className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span className="truncate">{t('workspace.tab.monitor')}</span>
                  </span>
                  {usageBadge && (
                    <span
                      className="shrink-0 font-mono text-[10px]"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      {usageBadge}
                    </span>
                  )}
                </button>
              )}
              {onToggleCollab && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="header-toggle-collab"
                  onClick={() => runAction(onToggleCollab)}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left"
                  style={{ color: 'var(--mo-fg-primary)' }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Users className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span className="truncate">{t('headerBar.collabTeam')}</span>
                  </span>
                  {collabOpen && (
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                    />
                  )}
                </button>
              )}
              {hasCompanion && onToggleGlance && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="header-toggle-glance"
                  onClick={() => runAction(onToggleGlance)}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left"
                  style={{ color: 'var(--mo-fg-primary)' }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <LayoutGrid className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span className="truncate">{t('headerBar.atAGlance')}</span>
                  </span>
                  {glanceOpen && (
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                    />
                  )}
                </button>
              )}
              {onOpenInputHandoff && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="header-input-handoff"
                  onClick={() => runAction(onOpenInputHandoff)}
                  className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                  style={{ color: 'var(--mo-fg-primary)' }}
                >
                  <KeyRound className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  <span className="truncate">{t('headerBar.zeroLeakHandoff')}</span>
                </button>
              )}
            </div>
          )}

          <div className="my-1 border-t" style={{ borderColor: 'var(--mo-border-default)' }} />
          <button
            type="button"
            role="menuitem"
            data-testid="header-open-shortcuts"
            onClick={() =>
              runAction(() => window.dispatchEvent(new CustomEvent('mateone:open-shortcuts')))
            }
            className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left"
            style={{ color: 'var(--mo-fg-secondary)' }}
          >
            <Keyboard className="h-3.5 w-3.5 shrink-0 opacity-75" />
            <span className="truncate">{t('shortcuts.openTitle')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
