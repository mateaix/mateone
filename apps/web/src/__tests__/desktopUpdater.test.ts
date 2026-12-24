import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkDesktopAppUpdate, installDesktopAppUpdate } from '../lib/localRuntime';
import tauriConfigRaw from '../../../desktop/src-tauri/tauri.conf.json?raw';
import updateSectionSource from '../features/settings/SettingsDesktopUpdateSection.tsx?raw';
import settingsViewSource from '../features/settings/SettingsView.tsx?raw';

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
    expect(cfg.version).toBe('0.3.0-SNAPSHOT');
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
});
