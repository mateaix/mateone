import { useI18n } from '../i18n';
import { useDesktopChrome, type DesktopChromeState } from '../lib/desktopChrome';

export function DesktopWindowControls({
  chrome: chromeProp,
  edgeBleed = true,
}: {
  chrome?: DesktopChromeState;
  edgeBleed?: boolean;
}) {
  const { t } = useI18n();
  const internalChrome = useDesktopChrome();
  const chrome = chromeProp ?? internalChrome;

  if (!chrome.customTitlebar || (chrome.platform !== 'windows' && chrome.platform !== 'linux')) {
    return null;
  }

  const minimizeLabel = t('window.minimize');
  const maxRestoreLabel = chrome.isMaximized ? t('window.restore') : t('window.maximize');
  const closeLabel = t('window.close');

  if (chrome.platform === 'windows') {
    return (
      <div
        data-testid="desktop-window-controls-windows"
        data-tauri-drag-region="false"
        data-no-drag=""
        className={`flex h-12 shrink-0 items-stretch ${edgeBleed ? '-mr-4' : ''}`}
      >
        <button
          type="button"
          tabIndex={-1}
          data-no-drag=""
          aria-label={minimizeLabel}
          title={minimizeLabel}
          onClick={chrome.minimize}
          className="mo-win-cap-btn inline-flex h-12 w-[46px] cursor-pointer items-center justify-center transition-colors"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M1 5h8" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
        <button
          type="button"
          tabIndex={-1}
          data-no-drag=""
          aria-label={maxRestoreLabel}
          title={maxRestoreLabel}
          onClick={chrome.toggleMaximize}
          className="mo-win-cap-btn inline-flex h-12 w-[46px] cursor-pointer items-center justify-center transition-colors"
        >
          {chrome.isMaximized ? (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M2.5 3.5v5h5v-5h-5Z" stroke="currentColor" strokeWidth="1" />
              <path d="M3.5 3.5v-2h5v5h-2" stroke="currentColor" strokeWidth="1" />
            </svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <rect x="1.5" y="1.5" width="7" height="7" stroke="currentColor" strokeWidth="1" />
            </svg>
          )}
        </button>
        <button
          type="button"
          tabIndex={-1}
          data-no-drag=""
          data-cap="close"
          aria-label={closeLabel}
          title={closeLabel}
          onClick={chrome.close}
          className="mo-win-cap-close inline-flex h-12 w-[46px] cursor-pointer items-center justify-center transition-colors"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" strokeWidth="1.1" />
          </svg>
        </button>
      </div>
    );
  }

  // Linux (GNOME CSD-inspired compact circular controls)
  return (
    <div
      data-testid="desktop-window-controls-linux"
      data-tauri-drag-region="false"
      data-no-drag=""
      className={`flex shrink-0 items-center gap-1.5 ${edgeBleed ? 'ml-1 border-l pl-2' : ''}`}
      style={edgeBleed ? { borderColor: 'var(--mo-border-default)' } : undefined}
    >
      <button
        type="button"
        tabIndex={-1}
        data-no-drag=""
        aria-label={minimizeLabel}
        title={minimizeLabel}
        onClick={chrome.minimize}
        className="mo-linux-cap-btn inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
          <path d="M2 5.5h6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      </button>
      <button
        type="button"
        tabIndex={-1}
        data-no-drag=""
        aria-label={maxRestoreLabel}
        title={maxRestoreLabel}
        onClick={chrome.toggleMaximize}
        className="mo-linux-cap-btn inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors"
      >
        {chrome.isMaximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <rect x="2" y="3.5" width="4.5" height="4.5" rx="0.5" stroke="currentColor" strokeWidth="1.2" />
            <path d="M3.5 2h4a.5.5 0 0 1 .5.5v4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <rect x="2" y="2" width="6" height="6" rx="0.8" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        )}
      </button>
      <button
        type="button"
        tabIndex={-1}
        data-no-drag=""
        data-cap="close"
        aria-label={closeLabel}
        title={closeLabel}
        onClick={chrome.close}
        className="mo-linux-cap-close inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
          <path d="M2.5 2.5l5 5M7.5 2.5l-5 5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
}
