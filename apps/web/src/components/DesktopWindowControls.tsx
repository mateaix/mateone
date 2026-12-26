import { useDesktopChrome, type DesktopChromeState } from '../lib/desktopChrome';

export function DesktopWindowControls({
  chrome: chromeProp,
  edgeBleed = true,
}: {
  chrome?: DesktopChromeState;
  edgeBleed?: boolean;
}) {
  const internalChrome = useDesktopChrome();
  const chrome = chromeProp ?? internalChrome;

  if (!chrome.customTitlebar || (chrome.platform !== 'windows' && chrome.platform !== 'linux')) {
    return null;
  }

  if (chrome.platform === 'windows') {
    return (
      <div
        data-testid="desktop-window-controls-windows"
        data-no-drag=""
        className={`flex h-12 shrink-0 items-stretch ${edgeBleed ? '-mr-4' : ''}`}
      >
        <button
          type="button"
          tabIndex={-1}
          data-no-drag=""
          aria-label="Minimize"
          title="Minimize"
          onClick={chrome.minimize}
          className="inline-flex h-12 w-[46px] cursor-pointer items-center justify-center transition-colors hover:bg-black/8 dark:hover:bg-white/10"
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M1 5h8" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
        <button
          type="button"
          tabIndex={-1}
          data-no-drag=""
          aria-label={chrome.isMaximized ? 'Restore' : 'Maximize'}
          title={chrome.isMaximized ? 'Restore' : 'Maximize'}
          onClick={chrome.toggleMaximize}
          className="inline-flex h-12 w-[46px] cursor-pointer items-center justify-center transition-colors hover:bg-black/8 dark:hover:bg-white/10"
          style={{ color: 'var(--mo-fg-primary)' }}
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
          aria-label="Close"
          title="Close"
          onClick={chrome.close}
          className="inline-flex h-12 w-[46px] cursor-pointer items-center justify-center transition-colors hover:bg-[#c42b1c] hover:text-white active:bg-[#b52719]"
          style={{ color: 'var(--mo-fg-primary)' }}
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
      data-no-drag=""
      className="ml-1 flex shrink-0 items-center gap-1.5 border-l pl-2"
      style={{ borderColor: 'var(--mo-border-default)' }}
    >
      <button
        type="button"
        tabIndex={-1}
        data-no-drag=""
        aria-label="Minimize"
        title="Minimize"
        onClick={chrome.minimize}
        className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors"
        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
          <path d="M2 5.5h6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      </button>
      <button
        type="button"
        tabIndex={-1}
        data-no-drag=""
        aria-label={chrome.isMaximized ? 'Restore' : 'Maximize'}
        title={chrome.isMaximized ? 'Restore' : 'Maximize'}
        onClick={chrome.toggleMaximize}
        className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors"
        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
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
        aria-label="Close"
        title="Close"
        onClick={chrome.close}
        className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[#c42b1c] hover:text-white"
        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
          <path d="M2.5 2.5l5 5M7.5 2.5l-5 5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
}
