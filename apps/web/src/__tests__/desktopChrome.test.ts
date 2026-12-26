import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectDesktopChromePlatform,
  getMainHeaderLeftPaddingClass,
  getSidebarTopBarPaddingClass,
} from '../lib/desktopChrome';

describe('desktopChrome helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults to web when not inside Tauri desktop', () => {
    vi.stubGlobal('window', { location: { search: '' } });
    expect(detectDesktopChromePlatform()).toBe('web');
    expect(getMainHeaderLeftPaddingClass(false, false)).toBe('pl-4');
    expect(getMainHeaderLeftPaddingClass(false, true)).toBe('pl-4');
    expect(getSidebarTopBarPaddingClass(false, false)).toBe('px-3');
  });

  it('supports desktopChrome query override for deterministic preview QA', () => {
    vi.stubGlobal('window', { location: { search: '?desktopChrome=macos' } });
    expect(detectDesktopChromePlatform()).toBe('macos');
    vi.stubGlobal('window', { location: { search: '?desktopChrome=windows' } });
    expect(detectDesktopChromePlatform()).toBe('windows');
    vi.stubGlobal('window', { location: { search: '?desktopChrome=linux' } });
    expect(detectDesktopChromePlatform()).toBe('linux');
  });

  it('detects macOS, Windows, and Linux inside Tauri desktop runtime', () => {
    vi.stubGlobal('window', { location: { search: '' }, __TAURI_INTERNALS__: {} });
    vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh)' });
    expect(detectDesktopChromePlatform()).toBe('macos');

    vi.stubGlobal('navigator', { platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0)' });
    expect(detectDesktopChromePlatform()).toBe('windows');

    vi.stubGlobal('navigator', { platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux)' });
    expect(detectDesktopChromePlatform()).toBe('linux');
  });

  it('computes macOS overlay traffic-light insets accurately', () => {
    expect(getSidebarTopBarPaddingClass(true, false)).toBe('pl-[82px] pr-3');
    expect(getSidebarTopBarPaddingClass(true, true)).toBe('px-3');
    expect(getMainHeaderLeftPaddingClass(true, false)).toBe('pl-[84px] lg:pl-4');
    expect(getMainHeaderLeftPaddingClass(true, true)).toBe('pl-[84px]');
  });
});
