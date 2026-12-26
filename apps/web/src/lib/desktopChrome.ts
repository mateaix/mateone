import { useCallback, useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { isTauriDesktop } from './connection';

export type DesktopChromePlatform = 'macos' | 'windows' | 'linux' | 'web';

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, label, [role="button"], [role="menuitem"], [data-no-drag]';

function readQueryOverrideFromLocation(): DesktopChromePlatform | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = new URLSearchParams(window.location.search).get('desktopChrome')?.trim().toLowerCase();
    if (raw === 'macos' || raw === 'windows' || raw === 'linux') {
      return raw;
    }
  } catch {
    // ignore malformed URL
  }
  return null;
}

// Capture before App.tsx normalizes the URL via history.replaceState on mount.
const INITIAL_QUERY_OVERRIDE: DesktopChromePlatform | null = readQueryOverrideFromLocation();

function getOverrideFromQuery(): DesktopChromePlatform | null {
  return readQueryOverrideFromLocation() ?? INITIAL_QUERY_OVERRIDE;
}

export function detectDesktopChromePlatform(): DesktopChromePlatform {
  const override = getOverrideFromQuery();
  if (override) return override;
  if (!isTauriDesktop()) return 'web';
  if (typeof navigator === 'undefined') return 'web';
  const ua = (navigator.userAgent || '').toLowerCase();
  const plat = (navigator.platform || '').toLowerCase();
  if (plat.includes('mac') || ua.includes('mac os x') || ua.includes('macintosh')) {
    return 'macos';
  }
  if (plat.includes('win') || ua.includes('windows')) {
    return 'windows';
  }
  return 'linux';
}

async function invokeDesktop<T = unknown>(cmd: string): Promise<T | null> {
  if (!isTauriDesktop() || typeof window === 'undefined') return null;
  const w = window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: <R>(command: string, args?: Record<string, unknown>) => Promise<R>;
    };
  };
  if (typeof w.__TAURI_INTERNALS__?.invoke !== 'function') return null;
  try {
    return await w.__TAURI_INTERNALS__.invoke<T>(cmd);
  } catch {
    return null;
  }
}

export interface DesktopChromeState {
  platform: DesktopChromePlatform;
  isDesktop: boolean;
  isMacOverlay: boolean;
  customTitlebar: boolean;
  isFullscreen: boolean;
  isMaximized: boolean;
  minimize: () => void;
  toggleMaximize: () => void;
  close: () => void;
  startDragging: () => void;
  onHeaderDoubleClick: (e: ReactMouseEvent<HTMLElement>) => void;
  onHeaderMouseDown: (e: ReactMouseEvent<HTMLElement>) => void;
}

export function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false;
  return Boolean((target as Element).closest(INTERACTIVE_SELECTOR));
}

export function getMainHeaderLeftPaddingClass(
  isMacOverlay: boolean,
  desktopSidebarCollapsed: boolean,
): string {
  if (!isMacOverlay) return 'pl-4';
  return desktopSidebarCollapsed ? 'pl-[84px]' : 'pl-[84px] lg:pl-4';
}

export function getSidebarTopBarPaddingClass(
  isMacOverlay: boolean,
  isMobile: boolean,
): string {
  if (isMacOverlay && !isMobile) return 'pl-[82px] pr-3';
  return 'px-3';
}

export function useDesktopChrome(): DesktopChromeState {
  const [platform] = useState<DesktopChromePlatform>(() => detectDesktopChromePlatform());
  const isSimulated = Boolean(getOverrideFromQuery());
  const isDesktop = platform !== 'web';
  const [customTitlebar, setCustomTitlebar] = useState<boolean>(() => isDesktop);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isDesktop || isSimulated || !isTauriDesktop()) return;
    let cancelled = false;
    const syncState = async () => {
      const info = await invokeDesktop<{ customTitlebar?: boolean }>('get_desktop_runtime_info');
      if (!cancelled && info && typeof info.customTitlebar === 'boolean') {
        setCustomTitlebar(info.customTitlebar);
      }
      const fs = await invokeDesktop<boolean>('desktop_window_is_fullscreen');
      if (!cancelled && typeof fs === 'boolean') setIsFullscreen(fs);
      const max = await invokeDesktop<boolean>('desktop_window_is_maximized');
      if (!cancelled && typeof max === 'boolean') setIsMaximized(max);
    };
    void syncState();
    const onResize = () => {
      void (async () => {
        const fs = await invokeDesktop<boolean>('desktop_window_is_fullscreen');
        if (!cancelled && typeof fs === 'boolean') setIsFullscreen(fs);
        const max = await invokeDesktop<boolean>('desktop_window_is_maximized');
        if (!cancelled && typeof max === 'boolean') setIsMaximized(max);
      })();
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
    };
  }, [isDesktop, isSimulated]);

  const minimize = useCallback(() => {
    void invokeDesktop('desktop_window_minimize');
  }, []);

  const toggleMaximize = useCallback(() => {
    void (async () => {
      const next = await invokeDesktop<boolean>('desktop_window_toggle_maximize');
      if (typeof next === 'boolean') setIsMaximized(next);
    })();
  }, []);

  const close = useCallback(() => {
    void invokeDesktop('desktop_window_close');
  }, []);

  const startDragging = useCallback(() => {
    void invokeDesktop('desktop_window_start_dragging');
  }, []);

  const onHeaderDoubleClick = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      if (!isDesktop || isInteractiveTarget(e.target)) return;
      toggleMaximize();
    },
    [isDesktop, toggleMaximize],
  );

  const onHeaderMouseDown = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      if (!isDesktop || isSimulated || e.button !== 0 || e.detail !== 1) return;
      if (isInteractiveTarget(e.target)) return;
      startDragging();
    },
    [isDesktop, isSimulated, startDragging],
  );

  const isMacOverlay = platform === 'macos' && customTitlebar && !isFullscreen;

  return {
    platform,
    isDesktop,
    isMacOverlay,
    customTitlebar,
    isFullscreen,
    isMaximized,
    minimize,
    toggleMaximize,
    close,
    startDragging,
    onHeaderDoubleClick,
    onHeaderMouseDown,
  };
}
