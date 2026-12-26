import { ArrowLeft, PanelLeft, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { getSidebarTopBarPaddingClass, useDesktopChrome } from '../lib/desktopChrome';

export function SidebarBrandTopBar({
  isMobile,
  onNewChat,
  onCollapseDesktop,
  onCloseMobile,
}: {
  isMobile: boolean;
  onNewChat: () => void;
  onCollapseDesktop?: () => void;
  onCloseMobile?: () => void;
}) {
  const { t } = useI18n();
  const chrome = useDesktopChrome();
  const padClass = getSidebarTopBarPaddingClass(chrome.isMacOverlay, isMobile);

  return (
    <div
      data-tauri-drag-region=""
      data-testid="sidebar-brand-topbar"
      onDoubleClick={chrome.onHeaderDoubleClick}
      onMouseDown={chrome.onHeaderMouseDown}
      className={`flex h-12 shrink-0 items-center justify-between gap-2 ${padClass}`}
    >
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

      <div className="flex shrink-0 items-center gap-0.5">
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
  );
}

export function SidebarSettingsTopBar({
  isMobile,
  onExitSettings,
  onCloseMobile,
}: {
  isMobile: boolean;
  onExitSettings: () => void;
  onCloseMobile?: () => void;
}) {
  const { t } = useI18n();
  const chrome = useDesktopChrome();
  const padClass = getSidebarTopBarPaddingClass(chrome.isMacOverlay, isMobile);

  return (
    <div
      data-tauri-drag-region=""
      data-testid="sidebar-settings-topbar"
      onDoubleClick={chrome.onHeaderDoubleClick}
      onMouseDown={chrome.onHeaderMouseDown}
      className={`flex h-12 shrink-0 items-center justify-between gap-2 ${padClass}`}
    >
      <button
        type="button"
        onClick={() => {
          onExitSettings();
          onCloseMobile?.();
        }}
        className="mo-hover inline-flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded-full px-2.5 text-sm font-semibold"
        style={{ color: 'var(--mo-fg-primary)' }}
      >
        <ArrowLeft className="h-4 w-4 shrink-0" />
        <span className="truncate">{t('sidebar.settingsTitle')}</span>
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
  );
}
