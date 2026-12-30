import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, X } from 'lucide-react';
import { useI18n } from '../../../i18n';
import { apiRequest } from '../../../lib/api';
import { isTauriDesktop } from '../../../lib/connection';
import {
  getDesktopRuntimeInfo,
  type DesktopAppUpdateInfo,
} from '../../../lib/localRuntime';
import type { NavSection } from '../../../lib/router';
import { sshTransport } from '../../ssh/sshTransport';
import type { SshHostAsset } from '../../ssh/sshTypes';
import {
  buildAutomationApiUrl,
  type AndroidUseStatusDto,
  type ComputerUseStatusDto,
} from '../../settings/SettingsComputerUseSection';
import {
  RemoteDesktopModal,
  RemotePowerWolModal,
  RemoteTerminalModal,
} from '../RemoteInteractiveModals';
import { UnattendedStartupModal } from '../UnattendedStartupModal';
import { remoteAccessApi, type RemoteOverview } from '../remoteAccessApi';
import { AppUpdatesPane } from './AppUpdatesPane';
import { DeviceStatusSidebar } from './DeviceStatusSidebar';
import { NetworkOverviewPane } from './NetworkOverviewPane';
import { PeerDeviceDetailPane } from './PeerDeviceDetailPane';
import {
  buildUnifiedDeviceItems,
  closeDeviceStatusModal,
  refreshDeviceStatusSummary,
  selectDeviceStatusTab,
  setDeviceStatusPane,
  useDeviceStatusModalState,
  useDeviceStatusSummary,
  type AccountDeviceStatusView,
  type CloudComputerSummary,
} from './deviceStatusStore';
import {
  SelfDeviceDetailPane,
  type BrowserExtStatusSummary,
} from './SelfDeviceDetailPane';

interface DeviceStatusModalProps {
  onNavigateSection: (section: NavSection) => void;
}

export function DeviceStatusModal({ onNavigateSection }: DeviceStatusModalProps) {
  const { t } = useI18n();
  const modal = useDeviceStatusModalState();
  const summary = useDeviceStatusSummary();

  const [overview, setOverview] = useState<RemoteOverview | null>(null);
  const [computerUse, setComputerUse] = useState<ComputerUseStatusDto | null>(null);
  const [androidUse, setAndroidUse] = useState<AndroidUseStatusDto | null>(null);
  const [browserExt, setBrowserExt] = useState<BrowserExtStatusSummary | null>(null);
  const [sshHosts, setSshHosts] = useState<SshHostAsset[]>([]);
  const [accountDevices, setAccountDevices] = useState<AccountDeviceStatusView[]>([]);
  const [clouds, setClouds] = useState<CloudComputerSummary[]>([]);
  const [backendHealthy, setBackendHealthy] = useState<boolean | null>(null);
  const [appVersion, setAppVersion] = useState('0.3.4-SNAPSHOT');
  const [updateInfo, setUpdateInfo] = useState<DesktopAppUpdateInfo | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [unattendedOpen, setUnattendedOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState(false);
  const [powerOpen, setPowerOpen] = useState(false);

  const anySubModalOpen = unattendedOpen || terminalOpen || desktopOpen || powerOpen;

  const loadSnapshot = useCallback(async () => {
    setRefreshing(true);
    try {
      const [
        summaryRes,
        cuRes,
        adRes,
        extRes,
        sshRes,
        accountRes,
        cloudRes,
        backendRes,
        rtInfoRes,
      ] = await Promise.allSettled([
        refreshDeviceStatusSummary(),
        fetch(buildAutomationApiUrl('/api/local/computer-use/status')).then(async (r) =>
          r.ok ? ((await r.json()) as ComputerUseStatusDto) : null,
        ),
        fetch(buildAutomationApiUrl('/api/local/android-use/status')).then(async (r) =>
          r.ok ? ((await r.json()) as AndroidUseStatusDto) : null,
        ),
        fetch(buildAutomationApiUrl('/api/local/browser-ext/status')).then(async (r) =>
          r.ok ? ((await r.json()) as BrowserExtStatusSummary) : null,
        ),
        sshTransport.listHosts(),
        apiRequest<{ devices?: AccountDeviceStatusView[] }>('/api/v1/devices/status')
          .then((res) => res.devices ?? [])
          .catch(() => apiRequest<AccountDeviceStatusView[]>('/api/v1/devices')),
        apiRequest<CloudComputerSummary[]>('/api/v1/cloud-computers'),
        apiRequest<{ status?: string }>('/api/v1/health'),
        isTauriDesktop() ? getDesktopRuntimeInfo() : Promise.resolve(null),
      ]);

      void summaryRes;
      if (cuRes.status === 'fulfilled') setComputerUse(cuRes.value);
      if (adRes.status === 'fulfilled') setAndroidUse(adRes.value);
      if (extRes.status === 'fulfilled') setBrowserExt(extRes.value);
      if (sshRes.status === 'fulfilled' && Array.isArray(sshRes.value)) setSshHosts(sshRes.value);
      if (accountRes.status === 'fulfilled' && Array.isArray(accountRes.value)) {
        setAccountDevices(accountRes.value);
      }
      if (cloudRes.status === 'fulfilled' && Array.isArray(cloudRes.value)) setClouds(cloudRes.value);
      setBackendHealthy(backendRes.status === 'fulfilled');
      if (rtInfoRes.status === 'fulfilled' && rtInfoRes.value?.appVersion) {
        setAppVersion(rtInfoRes.value.appVersion);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (summary.overview) {
      setOverview(summary.overview);
      if (summary.overview.hardware.appVersion) {
        setAppVersion(summary.overview.hardware.appVersion);
      }
    }
  }, [summary.overview]);

  useEffect(() => {
    if (!modal.open) return;
    setNotice(null);
    void loadSnapshot();
  }, [modal.open, loadSnapshot]);

  useEffect(() => {
    if (!modal.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !anySubModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeDeviceStatusModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal.open, anySubModalOpen]);

  const items = useMemo(
    () =>
      buildUnifiedDeviceItems({
        peers: overview?.peers ?? [],
        accountDevices,
        selfDeviceId: overview?.config.deviceId,
        selfDeviceName: overview?.config.deviceName,
        sshHosts,
        androidDevices: androidUse?.devices ?? [],
        clouds,
      }),
    [overview?.peers, overview?.config.deviceId, overview?.config.deviceName, accountDevices, sshHosts, androidUse?.devices, clouds],
  );

  const selectedItem = useMemo(
    () => (modal.selectedDeviceKey ? items.find((i) => i.key === modal.selectedDeviceKey) ?? null : null),
    [items, modal.selectedDeviceKey],
  );

  const permissionGap = Boolean(
    computerUse?.enabled &&
      computerUse.permissions &&
      ((computerUse.permissions.platform === 'macos' &&
        (computerUse.permissions.accessibility !== 'granted' ||
          computerUse.permissions.screenRecording !== 'granted')) ||
        !computerUse.permissions.driverReady),
  );

  const handleNavigateAndClose = (section: NavSection) => {
    closeDeviceStatusModal();
    onNavigateSection(section);
  };

  const handleOverviewUpdated = (next: RemoteOverview) => {
    setOverview(next);
    void refreshDeviceStatusSummary();
  };

  if (!modal.open) return null;

  const effectiveTab = modal.tab === 'device' && !selectedItem ? 'this-device' : modal.tab;

  return (
    <>
      {createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 backdrop-blur-[2px] sm:p-6"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !anySubModalOpen) {
              closeDeviceStatusModal();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('statusDevices.title')}
            data-testid="device-status-modal"
            className="mo-popover-panel relative flex h-[min(640px,calc(100vh-36px))] w-[min(940px,calc(100vw-24px))] overflow-hidden rounded-2xl"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={closeDeviceStatusModal}
              aria-label={t('statusDevices.closeModal')}
              className="mo-hover absolute right-3 top-3 z-20 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>

            {/* Two-Pane Body */}
            <div className="flex h-full w-full min-w-0">
              {/* Left Master Pane */}
              <div
                className={`h-full w-full shrink-0 md:block md:w-[296px] ${
                  modal.pane === 'detail' ? 'hidden md:block' : 'block'
                }`}
              >
                <DeviceStatusSidebar
                  activeTab={effectiveTab}
                  selectedDeviceKey={modal.selectedDeviceKey}
                  items={items}
                  overview={overview}
                  runtimeOnline={summary.runtimeOnline}
                  loading={summary.loading}
                  harnessesCount={summary.harnessesCount}
                  permissionGap={permissionGap}
                  appVersion={appVersion}
                  updateAvailableVersion={updateInfo?.updateAvailable ? (updateInfo.latestVersion ?? null) : null}
                  refreshing={refreshing}
                  onSelectTab={(tab, key) => selectDeviceStatusTab(tab, key ?? null)}
                  onRefresh={() => void loadSnapshot()}
                  onNavigateSection={handleNavigateAndClose}
                  onOpenDesktop={() => setDesktopOpen(true)}
                  onOpenTerminal={() => setTerminalOpen(true)}
                  onWakePeer={(mac) => {
                    void remoteAccessApi
                      .sendWol(mac)
                      .then(() => setNotice(t('statusDevices.wolSent')))
                      .catch((err) => setNotice(err instanceof Error ? err.message : String(err)));
                  }}
                />
              </div>

              {/* Right Detail Pane */}
              <section
                className={`h-full min-w-0 flex-1 overflow-y-auto p-5 pt-12 md:block md:p-6 md:pt-8 ${
                  modal.pane === 'list' ? 'hidden md:block' : 'block'
                }`}
              >
                {/* Mobile back button */}
                <button
                  type="button"
                  onClick={() => setDeviceStatusPane('list')}
                  className="mo-hover absolute left-3 top-3 inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium md:hidden"
                  style={{ color: 'var(--mo-fg-secondary)' }}
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>{t('statusDevices.back')}</span>
                </button>

                {notice && (
                  <div
                    className="mb-4 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <span>{notice}</span>
                    <button
                      type="button"
                      onClick={() => setNotice(null)}
                      className="cursor-pointer opacity-60 hover:opacity-100"
                    >
                      ✕
                    </button>
                  </div>
                )}

                {effectiveTab === 'this-device' && (
                  <SelfDeviceDetailPane
                    overview={overview}
                    runtimeOnline={summary.runtimeOnline}
                    harnessesCount={summary.harnessesCount}
                    activeSessions={summary.activeSessions}
                    computerUse={computerUse}
                    browserExt={browserExt}
                    onOverviewUpdated={handleOverviewUpdated}
                    onRefreshAll={() => void loadSnapshot()}
                    onSelectNetwork={() => selectDeviceStatusTab('network')}
                    onNavigateSection={handleNavigateAndClose}
                    onOpenUnattended={() => setUnattendedOpen(true)}
                    onOpenTerminal={() => setTerminalOpen(true)}
                    onOpenDesktop={() => setDesktopOpen(true)}
                    onOpenPower={() => setPowerOpen(true)}
                    onNotice={setNotice}
                  />
                )}

                {effectiveTab === 'device' && selectedItem && (
                  <PeerDeviceDetailPane
                    item={selectedItem}
                    onOverviewUpdated={handleOverviewUpdated}
                    onRefreshAll={() => void loadSnapshot()}
                    onOpenDesktop={() => setDesktopOpen(true)}
                    onOpenTerminal={() => setTerminalOpen(true)}
                    onNavigateSection={handleNavigateAndClose}
                    onNotice={setNotice}
                  />
                )}

                {effectiveTab === 'network' && (
                  <NetworkOverviewPane
                    overview={overview}
                    onOverviewUpdated={handleOverviewUpdated}
                    onNavigateSection={handleNavigateAndClose}
                    onNotice={setNotice}
                  />
                )}

                {effectiveTab === 'updates' && (
                  <AppUpdatesPane
                    appVersion={appVersion}
                    items={items}
                    backendHealthy={backendHealthy}
                    updateInfo={updateInfo}
                    onUpdateInfoChange={setUpdateInfo}
                  />
                )}
              </section>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Sub-modals rendered after main modal portal so z-50 stacks above it */}
      {overview && (
        <UnattendedStartupModal
          open={unattendedOpen}
          overview={overview}
          onClose={() => setUnattendedOpen(false)}
          onUpdated={handleOverviewUpdated}
        />
      )}
      <RemoteTerminalModal open={terminalOpen} onClose={() => setTerminalOpen(false)} />
      <RemoteDesktopModal open={desktopOpen} onClose={() => setDesktopOpen(false)} />
      <RemotePowerWolModal
        open={powerOpen}
        powerAllowed={Boolean(overview?.config.remoteControlEnabled && overview?.config.remotePowerEnabled)}
        onClose={() => setPowerOpen(false)}
      />
    </>
  );
}
