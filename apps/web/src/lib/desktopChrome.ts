import { useCallback, useEffect, useState } from 'react';
import { isTauriDesktop } from './connection';

export type DesktopChromePlatform = 'macos' | 'windows' | 'linux' | 'web';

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
  dragRegion: 'deep' | undefined;
  isFullscreen: boolean;
  isMaximized: boolean;
  minimize: () => void;
  toggleMaximize: () => void;
  close: () => void;
  startDragging: () => void;
}

export function computeIsMacOverlay(
  platform: DesktopChromePlatform,
  customTitlebar: boolean,
  isFullscreen: boolean,
): boolean {
  return platform === 'macos' && customTitlebar && !isFullscreen;
}

export function getDragRegionAttr(customTitlebar: boolean): 'deep' | undefined {
  return customTitlebar ? 'deep' : undefined;
}

export function getMainHeaderLeftPaddingClass(
  isMacOverlay: boolean,
  desktopSidebarCollapsed: boolean,
): string {
  if (!isMacOverlay) return 'pl-4';
  return desktopSidebarCollapsed ? 'pl-[84px]' : 'pl-[84px] lg:pl-4';
}

export function getSidebarTopBarPaddingClass(isMacOverlay: boolean): string {
  if (isMacOverlay) return 'pl-[82px] pr-3';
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
    let followUpTimer: number | null = null;

    const syncWindowFlags = async () => {
      const fs = await invokeDesktop<boolean>('desktop_window_is_fullscreen');
      if (!cancelled && typeof fs === 'boolean') setIsFullscreen(fs);
      const max = await invokeDesktop<boolean>('desktop_window_is_maximized');
      if (!cancelled && typeof max === 'boolean') setIsMaximized(max);
    };

    const syncState = async () => {
      const info = await invokeDesktop<{ customTitlebar?: boolean }>('get_desktop_runtime_info');
      if (!cancelled && info && typeof info.customTitlebar === 'boolean') {
        setCustomTitlebar(info.customTitlebar);
      }
      await syncWindowFlags();
    };
    void syncState();

    const onResize = () => {
      void syncWindowFlags();
      if (followUpTimer !== null) {
        window.clearTimeout(followUpTimer);
      }
      // Follow up after macOS fullscreen transition animation settles (~350ms).
      followUpTimer = window.setTimeout(() => {
        followUpTimer = null;
        void syncWindowFlags();
      }, 350);
    };
    const onFocus = () => {
      void syncWindowFlags();
    };
    const onVisibilityChange = () => {
      if (!document.hidden) {
        void syncWindowFlags();
      }
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      if (followUpTimer !== null) {
        window.clearTimeout(followUpTimer);
      }
      window.removeEventListener('resize', onResize);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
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

  const isMacOverlay = computeIsMacOverlay(platform, customTitlebar, isFullscreen);
  const dragRegion = getDragRegionAttr(customTitlebar);

  return {
    platform,
    isDesktop,
    isMacOverlay,
    customTitlebar,
    dragRegion,
    isFullscreen,
    isMaximized,
    minimize,
    toggleMaximize,
    close,
    startDragging,
  };
}
