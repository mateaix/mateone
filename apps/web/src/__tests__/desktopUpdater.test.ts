import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkDesktopAppUpdate, installDesktopAppUpdate } from '../lib/localRuntime';
import tauriConfigRaw from '../../../desktop/src-tauri/tauri.conf.json?raw';
import updateSectionSource from '../features/settings/SettingsDesktopUpdateSection.tsx?raw';
import settingsViewSource from '../features/settings/SettingsView.tsx?raw';
import appUpdatesPaneSource from '../features/devices/status/AppUpdatesPane.tsx?raw';
import appShellSource from '../components/AppShell.tsx?raw';
import themeControlsSource from '../components/ThemeLanguageControls.tsx?raw';
import whatsNewModalSource from '../features/updates/WhatsNewModal.tsx?raw';
import {
  aggregateReleaseNotes,
  isDismissedToday,
  markWhatsNewSeen,
  parseMarkdownReleaseNotes,
  RELEASE_BUNDLES,
  setDismissedToday,
  shouldAutoOpenWhatsNew,
} from '../features/updates/releaseNotesData';

describe('Desktop Tauri v2 auto-updater', () => {
  const origWindow = globalThis.window;

  beforeEach(() => {
    const fakeWindow = {
      location: { origin: 'tauri://localhost' },
      __TAURI_INTERNALS__: {
        invoke: vi.fn(),
      },
    } as unknown as Window;
    Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
  });

  it('keeps v0.1.0 identity invariants and configures signed updater endpoints', () => {
    const cfg = JSON.parse(tauriConfigRaw) as {
      productName: string;
      version: string;
      identifier: string;
      bundle?: { createUpdaterArtifacts?: boolean };
      plugins?: { updater?: { pubkey?: string; endpoints?: string[] } };
    };
    expect(cfg.productName).toBe('MateOne');
    expect(cfg.identifier).toBe('vip.mate.mateone.desktop');
    expect(cfg.version).toBe('0.3.3-SNAPSHOT');
    expect(cfg.bundle?.createUpdaterArtifacts).toBe(true);
    expect(cfg.plugins?.updater?.pubkey?.length).toBeGreaterThan(40);
    expect(cfg.plugins?.updater?.endpoints?.length).toBeGreaterThanOrEqual(2);
    expect(cfg.plugins?.updater?.endpoints?.[0]).toContain('github.com/mateaix/mateone');
    expect(cfg.plugins?.updater?.endpoints?.[1]).toContain('gitee.com/mateos/mateone');
  });

  it('invokes check_desktop_update and install_desktop_update commands in Tauri runtime', async () => {
    const invokeMock = (
      window as unknown as { __TAURI_INTERNALS__: { invoke: ReturnType<typeof vi.fn> } }
    ).__TAURI_INTERNALS__.invoke;

    invokeMock.mockResolvedValueOnce({
      currentVersion: '0.2.0',
      updateAvailable: true,
      latestVersion: '0.2.1',
      releaseDate: '2026-12-25',
      releaseNotes: 'Bug fixes',
      checkedAtMs: 1234,
    });
    const info = await checkDesktopAppUpdate();
    expect(invokeMock).toHaveBeenCalledWith('check_desktop_update');
    expect(info.updateAvailable).toBe(true);
    expect(info.latestVersion).toBe('0.2.1');

    invokeMock.mockResolvedValueOnce({
      installed: true,
      version: '0.2.1',
      message: 'Updated',
    });
    const installRes = await installDesktopAppUpdate();
    expect(invokeMock).toHaveBeenCalledWith('install_desktop_update');
    expect(installRes.installed).toBe(true);
  });

  it('mounts SettingsDesktopUpdateSection inside SettingsView', () => {
    expect(settingsViewSource).toContain('SettingsDesktopUpdateSection');
    expect(updateSectionSource).toContain('checkDesktopAppUpdate');
    expect(updateSectionSource).toContain('installDesktopAppUpdate');
  });

  it('aggregates, parses, and persists WhatsNewModal release notes across themes', () => {
    const singleGroups = aggregateReleaseNotes(RELEASE_BUNDLES.slice(0, 1), true);
    expect(singleGroups.map((g) => g.category)).toEqual([
      'features',
      'improvements',
      'performance',
      'fixes',
      'security',
    ]);
    expect(singleGroups.reduce((n, g) => n + g.count, 0)).toBe(RELEASE_BUNDLES[0].entries.length);

    const multiGroups = aggregateReleaseNotes(RELEASE_BUNDLES, false);
    const totalMulti = RELEASE_BUNDLES.reduce((n, b) => n + b.entries.length, 0);
    expect(multiGroups.reduce((n, g) => n + g.count, 0)).toBe(totalMulti);

    const parsed = parseMarkdownReleaseNotes(
      'v0.3.4',
      '- Added new workspace shortcut\n- Fix rare crash on exit\n- Faster cache lookup\n- Security DLP hardening',
      '2027-01-05',
    );
    expect(parsed.version).toBe('0.3.4');
    expect(parsed.entries.map((e) => e.category)).toEqual([
      'features',
      'fixes',
      'performance',
      'security',
    ]);

    const mem = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    } as Storage;
    const day1 = new Date('2026-12-30T09:00:00Z');
    const day2 = new Date('2026-12-31T09:00:00Z');

    expect(shouldAutoOpenWhatsNew('0.3.3', fakeStorage, day1)).toBe(false);
    markWhatsNewSeen('0.3.2', fakeStorage);
    expect(shouldAutoOpenWhatsNew('0.3.3-SNAPSHOT', fakeStorage, day1)).toBe(false);
    expect(shouldAutoOpenWhatsNew('0.3.3', fakeStorage, day1)).toBe(true);
    setDismissedToday(true, fakeStorage, day1);
    expect(isDismissedToday(fakeStorage, day1)).toBe(true);
    expect(shouldAutoOpenWhatsNew('0.3.3', fakeStorage, day1)).toBe(false);
    expect(isDismissedToday(fakeStorage, day2)).toBe(false);
    expect(shouldAutoOpenWhatsNew('0.3.3', fakeStorage, day2)).toBe(true);

    expect(whatsNewModalSource).toContain('var(--mo-send-bg)');
    expect(whatsNewModalSource).toContain('var(--mo-tone-accent-bg)');
    expect(whatsNewModalSource).not.toContain('#38bdf8');
    expect(whatsNewModalSource).not.toContain('--mo-bg-app');
    expect(appShellSource).toContain('WhatsNewModal');
    expect(appShellSource).toContain('OPEN_WHATS_NEW_EVENT');
    expect(themeControlsSource).toContain('topbar-update-pill');
    expect(updateSectionSource).toContain('openWhatsNewModal');
    expect(appUpdatesPaneSource).toContain('openWhatsNewModal');
    expect(updateSectionSource).not.toContain('#059669');
    expect(appUpdatesPaneSource).not.toContain('rgba(59,130,246');
  });
});
