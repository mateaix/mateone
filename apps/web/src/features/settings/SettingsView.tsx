import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Cpu,
  Globe,
  HardDrive,
  Palette,
  Plus,
  RefreshCw,
  Save,
  Server,
  Sliders,
  Terminal,
  Trash2,
  Wifi,
} from 'lucide-react';
import { apiRequest, probeBackendHealth, type BackendHealthProbe, type LocaleCode, type ThemeMode } from '../../lib/api';
import { SettingsBrowserAutomationSection } from './SettingsBrowserAutomationSection';
import { SettingsComputerUseSection } from './SettingsComputerUseSection';
import { SettingsDesktopUpdateSection } from './SettingsDesktopUpdateSection';
import { SettingsDiagnosticsSection } from './SettingsDiagnosticsSection';
import { SettingsEnterpriseConnectSection } from './SettingsEnterpriseConnectSection';
import { SettingsNotificationsSection } from './SettingsNotificationsSection';
import { SettingsCloudInboxAndFeedbackSection } from './SettingsCloudInboxAndFeedbackSection';
import { SettingsToolchainsSection } from './SettingsToolchainsSection';
import { SettingsTrustedWorkspacesSection } from './SettingsTrustedWorkspacesSection';
import { registerDirtyFormGuard } from '../../lib/unsavedChangesGuard';
import { useTheme } from '../../theme';
import {
  DEFAULT_CONNECTION_CONFIG,
  getConnectionConfig,
  isTauriDesktop,
  normalizeEndpointUrl,
  saveConnectionConfig,
  type BackendServerProfile,
  type ConnectionConfig,
  type ExecutionMode,
} from '../../lib/connection';
import {
  discoverLocalModelsDualPlane,
  probeLocalServices,
  restartDesktopLocalDaemon,
  type LocalEngineProbeReport,
} from '../../lib/localRuntime';
import {
  getLocalStoreStats,
  syncLocalWorkspaceToBackend,
  type LocalStoreStatsView,
} from '../../lib/localWorkspaceStore';
import { useI18n } from '../../i18n';
import { SetupConciergeCard } from '../../components/SetupConciergeCard';
import { UiButton, UiInput, UiModal, UiPageHeader, UiSegmentedControl, UiSelect } from '../../components/ui';
import {
  isInterruptedTurnAutoResumeEnabled,
  setInterruptedTurnAutoResumeEnabled,
} from '../workspace/inFlightTurnJournal';
import type { LocalDiscoveryReport } from '../models/types';

interface RegionEndpoint {
  id: string;
  name: string;
  apiBaseUrl: string;
  relayWsUrl: string;
  defaultRegion: boolean;
}

interface AuxiliaryModels {
  titleModel: string;
  compactionModel: string;
  memoryModel: string;
  utilityModel: string;
  region: string;
  contextCompactThresholdPct: number;
}

interface WorkspacePreferencesView {
  accountId: string;
  region: string;
  activeEndpoint: RegionEndpoint;
  auxiliaryModels: AuxiliaryModels;
}

const DAEMON_CLI_CMD = 'mateone daemon';

export function SettingsView() {
  const { t, locale, setLocale, locales } = useI18n();
  const { mode, setMode, themeId, setThemeId, presets } = useTheme();

  // Dual-plane connection state
  const [connCfg, setConnCfg] = useState<ConnectionConfig>(() => getConnectionConfig());
  const [backendDraft, setBackendDraft] = useState(connCfg.backendUrl);
  const [bridgeDraft, setBridgeDraft] = useState(connCfg.localBridgeUrl);
  const [runtimeDraft, setRuntimeDraft] = useState(connCfg.localRuntimeUrl);
  const [relayDraft, setRelayDraft] = useState(connCfg.localRelayUrl);
  const [mcpDraft, setMcpDraft] = useState(connCfg.localMcpUrl);

  const [backendProbe, setBackendProbe] = useState<BackendHealthProbe | null>(null);
  const [probingBackend, setProbingBackend] = useState(false);
  const [localProbe, setLocalProbe] = useState<LocalEngineProbeReport | null>(null);
  const [localModelsReport, setLocalModelsReport] = useState<LocalDiscoveryReport | null>(null);
  const [probingLocal, setProbingLocal] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [localStats, setLocalStats] = useState<LocalStoreStatsView | null>(null);
  const [syncingLocal, setSyncingLocal] = useState(false);

  // Add Server Modal
  const [addServerOpen, setAddServerOpen] = useState(false);
  const [newServerName, setNewServerName] = useState('');
  const [newServerUrl, setNewServerUrl] = useState('https://');

  // Existing Preferences / Auxiliary Models state
  const [regions, setRegions] = useState<RegionEndpoint[]>([]);
  const [region, setRegion] = useState('global');
  const [titleModel, setTitleModel] = useState('');
  const [compactionModel, setCompactionModel] = useState('');
  const [memoryModel, setMemoryModel] = useState('');
  const [utilityModel, setUtilityModel] = useState('');
  const [thresholdPct, setThresholdPct] = useState(80);
  const [autoResumeInterrupted, setAutoResumeInterrupted] = useState(() =>
    isInterruptedTurnAutoResumeEnabled(),
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [savedPrefsSnapshot, setSavedPrefsSnapshot] = useState<{
    region: string;
    titleModel: string;
    compactionModel: string;
    memoryModel: string;
    utilityModel: string;
    thresholdPct: number;
  } | null>(null);
  const hasUnsavedRef = useRef(false);

  const runDiagnostics = useCallback(async (cfgOverride?: Partial<ConnectionConfig>, forceRefresh = false) => {
    const active = { ...getConnectionConfig(), ...cfgOverride };
    setProbingBackend(true);
    setProbingLocal(true);
    const [bHealth, lHealth, lModels, lStats] = await Promise.all([
      probeBackendHealth(active.backendUrl),
      probeLocalServices(active, { refresh: forceRefresh }),
      discoverLocalModelsDualPlane(active.localBridgeUrl)
        .then((r) => r.report)
        .catch(() => ({ endpoints: [], models: [] })),
      getLocalStoreStats(),
    ]);
    setBackendProbe(bHealth);
    setLocalProbe(lHealth);
    setLocalModelsReport(lModels);
    setLocalStats(lStats);
    setProbingBackend(false);
    setProbingLocal(false);
  }, []);

  const loadPreferences = useCallback(async () => {
    setLoading(true);
    setPrefsError(null);
    try {
      const [regList, prefs] = await Promise.all([
        apiRequest<RegionEndpoint[]>('/api/v1/preferences/regions'),
        apiRequest<WorkspacePreferencesView>('/api/v1/preferences'),
      ]);
      setRegions(regList);
      setRegion(prefs.region);
      setTitleModel(prefs.auxiliaryModels.titleModel);
      setCompactionModel(prefs.auxiliaryModels.compactionModel);
      setMemoryModel(prefs.auxiliaryModels.memoryModel);
      setUtilityModel(prefs.auxiliaryModels.utilityModel);
      setThresholdPct(prefs.auxiliaryModels.contextCompactThresholdPct);
      setSavedPrefsSnapshot({
        region: prefs.region,
        titleModel: prefs.auxiliaryModels.titleModel,
        compactionModel: prefs.auxiliaryModels.compactionModel,
        memoryModel: prefs.auxiliaryModels.memoryModel,
        utilityModel: prefs.auxiliaryModels.utilityModel,
        thresholdPct: prefs.auxiliaryModels.contextCompactThresholdPct,
      });
    } catch (e) {
      setPrefsError(e instanceof Error ? e.message : 'Backend unreachable');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.all([runDiagnostics(), loadPreferences()]);
  }, [runDiagnostics, loadPreferences]);

  const handleModeChange = (nextMode: ExecutionMode) => {
    const updated = saveConnectionConfig({ mode: nextMode });
    setConnCfg(updated);
    const modeName =
      nextMode === 'hybrid'
        ? t('settings.modeHybrid')
        : nextMode === 'backend'
          ? t('settings.modeBackend')
          : t('settings.modeLocal');
    setSavedNotice(t('settings.switchedModeNotice', { mode: modeName }));
  };

  const handleApplyBackendUrl = async (targetUrl?: string) => {
    const normalized = normalizeEndpointUrl(targetUrl !== undefined ? targetUrl : backendDraft);
    setBackendDraft(normalized);
    const updated = saveConnectionConfig({ backendUrl: normalized });
    setConnCfg(updated);
    await Promise.all([runDiagnostics(updated), loadPreferences()]);
    setSavedNotice(
      t('settings.appliedBackendNotice', {
        url: normalized || t('settings.localProxyDefault'),
      }),
    );
  };

  const handleApplyLocalEndpoints = async () => {
    const updated = saveConnectionConfig({
      localBridgeUrl: bridgeDraft,
      localRuntimeUrl: runtimeDraft,
      localRelayUrl: relayDraft,
      localMcpUrl: mcpDraft,
    });
    setConnCfg(updated);
    await runDiagnostics(updated);
    setSavedNotice(t('settings.localEndpointsSaved'));
  };

  const handleResetDefaults = async () => {
    const updated = saveConnectionConfig(DEFAULT_CONNECTION_CONFIG);
    setConnCfg(updated);
    setBackendDraft(updated.backendUrl);
    setBridgeDraft(updated.localBridgeUrl);
    setRuntimeDraft(updated.localRuntimeUrl);
    setRelayDraft(updated.localRelayUrl);
    setMcpDraft(updated.localMcpUrl);
    await Promise.all([runDiagnostics(updated), loadPreferences()]);
  };

  const handleAddServer = () => {
    const url = normalizeEndpointUrl(newServerUrl);
    if (!newServerName.trim() || !url) return;
    const item: BackendServerProfile = {
      id: `srv_${Date.now()}`,
      name: newServerName.trim(),
      url,
      builtIn: false,
    };
    const nextServers = [...connCfg.servers, item];
    const updated = saveConnectionConfig({ servers: nextServers, backendUrl: url });
    setConnCfg(updated);
    setBackendDraft(url);
    setAddServerOpen(false);
    setNewServerName('');
    setNewServerUrl('https://');
    void runDiagnostics(updated);
  };

  const handleDeleteServer = (id: string) => {
    const nextServers = connCfg.servers.filter((s) => s.id !== id || s.builtIn);
    const updated = saveConnectionConfig({ servers: nextServers });
    setConnCfg(updated);
  };

  const handleSavePrefs = async () => {
    setSavedNotice(null);
    const updated = await apiRequest<WorkspacePreferencesView>('/api/v1/preferences', {
      method: 'PUT',
      body: JSON.stringify({
        region,
        titleModel,
        compactionModel,
        memoryModel,
        utilityModel,
        contextCompactThresholdPct: thresholdPct,
      }),
    });
    setRegion(updated.region);
    setSavedPrefsSnapshot({
      region: updated.region,
      titleModel,
      compactionModel,
      memoryModel,
      utilityModel,
      thresholdPct,
    });
    setSavedNotice(t('settings.savedRegionPrefsNotice', { region: updated.activeEndpoint.name }));
  };

  const endpointDirty =
    backendDraft !== connCfg.backendUrl ||
    bridgeDraft !== connCfg.localBridgeUrl ||
    runtimeDraft !== connCfg.localRuntimeUrl ||
    relayDraft !== connCfg.localRelayUrl ||
    mcpDraft !== connCfg.localMcpUrl;
  const prefsDirty =
    !loading &&
    !prefsError &&
    savedPrefsSnapshot !== null &&
    (region !== savedPrefsSnapshot.region ||
      titleModel !== savedPrefsSnapshot.titleModel ||
      compactionModel !== savedPrefsSnapshot.compactionModel ||
      memoryModel !== savedPrefsSnapshot.memoryModel ||
      utilityModel !== savedPrefsSnapshot.utilityModel ||
      thresholdPct !== savedPrefsSnapshot.thresholdPct);
  const hasUnsavedChanges = endpointDirty || prefsDirty;
  hasUnsavedRef.current = hasUnsavedChanges;

  useEffect(() => {
    return registerDirtyFormGuard(
      'settings-view',
      () => hasUnsavedRef.current,
      t('settings.unsavedLeaveConfirm'),
    );
  }, [t]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  const handleDiscardUnsaved = () => {
    setBackendDraft(connCfg.backendUrl);
    setBridgeDraft(connCfg.localBridgeUrl);
    setRuntimeDraft(connCfg.localRuntimeUrl);
    setRelayDraft(connCfg.localRelayUrl);
    setMcpDraft(connCfg.localMcpUrl);
    if (savedPrefsSnapshot) {
      setRegion(savedPrefsSnapshot.region);
      setTitleModel(savedPrefsSnapshot.titleModel);
      setCompactionModel(savedPrefsSnapshot.compactionModel);
      setMemoryModel(savedPrefsSnapshot.memoryModel);
      setUtilityModel(savedPrefsSnapshot.utilityModel);
      setThresholdPct(savedPrefsSnapshot.thresholdPct);
    }
  };

  const onlineServices = (localProbe?.services ?? []).filter((s) => s.ok).length;
  const availableClis = (localProbe?.harnesses ?? []).filter((h) => h.available);
  const localModelsCount = localModelsReport?.models?.length ?? 0;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <UiPageHeader
        title={t('settings.connectionTitle')}
        subtitle={t('settings.connectionSubtitle')}
        actions={
          <UiButton
            variant="secondary"
            size="sm"
            onClick={() => void Promise.all([runDiagnostics(undefined, true), loadPreferences()])}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${probingBackend || probingLocal || loading ? 'animate-spin' : ''}`} />
            <span>{t('common.refresh')}</span>
          </UiButton>
        }
      />

      {hasUnsavedChanges && (
        <div
          data-testid="settings-unsaved-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-300"
        >
          <span>{t('settings.unsavedBanner')}</span>
          <UiButton variant="secondary" size="sm" onClick={handleDiscardUnsaved}>
            <span>{t('settings.discardChangesBtn')}</span>
          </UiButton>
        </div>
      )}

      {savedNotice && (
        <div
          className="flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-500"
        >
          <span>{savedNotice}</span>
          <button type="button" onClick={() => setSavedNotice(null)} className="cursor-pointer opacity-80 hover:opacity-100">
            ×
          </button>
        </div>
      )}

      {/* 0. Appearance & Language Card (moved out of top-right chrome) */}
      <section
        className="space-y-4 rounded-2xl border p-5"
        style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
      >
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Palette className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{t('settings.appearanceTitle')}</span>
          </h3>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('settings.appearanceSubtitle')}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 text-xs">
            <div className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('settings.appearanceModeLabel')}
            </div>
            <UiSegmentedControl
              value={mode}
              onChange={(next) => setMode(next as ThemeMode)}
              options={[
                { id: 'light', label: t('theme.light') },
                { id: 'dark', label: t('theme.dark') },
                { id: 'system', label: t('theme.system') },
              ]}
            />
          </div>

          <label className="space-y-1.5 text-xs">
            <span className="block font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('settings.languageLabel')}
            </span>
            <UiSelect
              variant="field"
              ariaLabel={t('settings.languageLabel')}
              value={locale}
              onChange={(next) => setLocale(next as LocaleCode)}
              options={locales.map((l) => ({ value: l.code, label: l.displayName }))}
            />
          </label>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('settings.themePresetLabel')}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            {presets.map((preset) => {
              const selected = themeId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setThemeId(preset.id)}
                  className="mo-hover flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors"
                  style={{
                    backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                    borderColor: selected ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                      {preset.name}
                    </div>
                    <div className="mt-1 flex items-center gap-1">
                      <span
                        className="h-2.5 w-2.5 rounded-full border"
                        style={{ backgroundColor: preset.tokens.bgCanvas, borderColor: 'var(--mo-border-default)' }}
                      />
                      <span
                        className="h-2.5 w-2.5 rounded-full border"
                        style={{ backgroundColor: preset.tokens.bgSurface, borderColor: 'var(--mo-border-default)' }}
                      />
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: preset.tokens.accentPrimary }}
                      />
                    </div>
                  </div>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-blue-500" />}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 1. Unified Live Connection Health & Conversational Concierge */}
      <section
        className="space-y-4 rounded-2xl border p-5"
        style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              <Cpu className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
              <span>{t('settings.executionPlaneTitle')}</span>
            </h3>
            <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('settings.executionPlaneTagline')}
            </p>
          </div>

          <UiSegmentedControl
            value={connCfg.mode}
            onChange={(next) => handleModeChange(next as ExecutionMode)}
            options={[
              { id: 'hybrid', label: t('settings.modeHybrid') },
              { id: 'backend', label: t('settings.modeBackend') },
              { id: 'local', label: t('settings.modeLocal') },
            ]}
          />
        </div>

        {/* Compact 2-Column Live Topology Summary */}
        <div className="grid gap-3 md:grid-cols-2">
          <div
            className="rounded-xl border p-3.5 text-xs"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                <Cloud className="h-3.5 w-3.5 text-blue-500" />
                <span>{t('settings.controlPlaneLabel')}</span>
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: backendProbe?.ok ? 'rgba(22,163,74,0.12)' : 'rgba(239,68,68,0.12)',
                  color: backendProbe?.ok ? '#16a34a' : '#ef4444',
                }}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${backendProbe?.ok ? 'bg-emerald-500' : 'bg-red-500'}`} />
                {backendProbe?.ok
                  ? `${t('settings.onlineStatus')} · ${backendProbe.latencyMs} ms`
                  : t('settings.offlineStatus')}
              </span>
            </div>
            <div className="mt-1.5 truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {connCfg.backendUrl || t('settings.sameOriginProxy')}
            </div>
          </div>

          <div
            className="rounded-xl border p-3.5 text-xs"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                <HardDrive className="h-3.5 w-3.5 text-emerald-500" />
                <span>{t('settings.localPlaneLabel')}</span>
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: onlineServices > 0 ? 'rgba(22,163,74,0.12)' : 'var(--mo-pill-bg)',
                  color: onlineServices > 0 ? '#16a34a' : 'var(--mo-fg-muted)',
                }}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${onlineServices > 0 ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                {onlineServices}/4 {t('settings.servicesOnline')}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              <span>
                {t('settings.cliReadyLocalModels', {
                  clis: availableClis.length,
                  models: localModelsCount,
                })}
              </span>
              {availableClis.slice(0, 3).map((h) => (
                <span
                  key={h.kind}
                  className="rounded-full border px-1.5 py-0.2 font-mono text-[10px]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  {h.binary}
                </span>
              ))}
            </div>
            {localStats && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[11px]" style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}>
                <span>
                  {t('settings.localStoreSummary', {
                    sessions: localStats.sessionsCount,
                    unsynced: localStats.unsyncedSessionsCount,
                  })}
                </span>
                {backendProbe?.ok && localStats.unsyncedSessionsCount > 0 && connCfg.mode !== 'local' && (
                  <UiButton
                    size="xs"
                    variant="secondary"
                    disabled={syncingLocal}
                    onClick={async () => {
                      setSyncingLocal(true);
                      try {
                        const res = await syncLocalWorkspaceToBackend();
                        setSavedNotice(t('settings.syncedSessionsNotice', { count: res.syncedSessions }));
                        await runDiagnostics();
                      } finally {
                        setSyncingLocal(false);
                      }
                    }}
                  >
                    <RefreshCw className={`h-3 w-3 ${syncingLocal ? 'animate-spin' : ''}`} />
                    <span>{t('settings.syncToBackendBtn')}</span>
                  </UiButton>
                )}
              </div>
            )}
          </div>
        </div>

        <SetupConciergeCard
          scope="connection"
          compact
          onCompleted={() => {
            const updated = getConnectionConfig();
            setConnCfg(updated);
            setBackendDraft(updated.backendUrl);
            setBridgeDraft(updated.localBridgeUrl);
            setRuntimeDraft(updated.localRuntimeUrl);
            setRelayDraft(updated.localRelayUrl);
            setMcpDraft(updated.localMcpUrl);
            void runDiagnostics(updated);
          }}
        />
      </section>

      {/* 1.5 One-Click Enterprise Control Plane Connect */}
      <SettingsEnterpriseConnectSection
        onSynced={() => {
          const updated = getConnectionConfig();
          setConnCfg(updated);
          setBackendDraft(updated.backendUrl);
          void Promise.all([runDiagnostics(updated), loadPreferences()]);
        }}
      />

      {/* 2. Closed-by-default Advanced & Developer Settings Accordion */}
      <section
        className="overflow-hidden rounded-2xl border"
        style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-composer-border)' }}
      >
        <button
          type="button"
          onClick={() => setAdvancedOpen((v) => !v)}
          className="mo-hover flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-4 text-left"
        >
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              <Sliders className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
              <span>{t('settings.advancedDevTitle')}</span>
            </div>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('settings.advancedDevDesc')}
            </p>
          </div>
          {advancedOpen ? (
            <ChevronDown className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          )}
        </button>

        {advancedOpen && (
          <div className="space-y-5 border-t p-5" style={{ borderColor: 'var(--mo-border-default)' }}>
            {/* Remote Java Backend Manager */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  <Server className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
                  <span>{t('settings.remoteBackendTitle')}</span>
                </h4>
                <UiButton variant="secondary" size="sm" onClick={() => setAddServerOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('settings.addServerBtn')}</span>
                </UiButton>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                {connCfg.servers.map((srv) => {
                  const active = normalizeEndpointUrl(connCfg.backendUrl) === normalizeEndpointUrl(srv.url);
                  return (
                    <div
                      key={srv.id}
                      onClick={() => void handleApplyBackendUrl(srv.url)}
                      className="mo-hover flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                      style={{
                        backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                        borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                          <span className="truncate">{srv.name}</span>
                          {active && <Check className="h-3 w-3 shrink-0 text-blue-500" />}
                        </div>
                        <div className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {srv.url || '/api (Vite / Same-Origin Proxy)'}
                        </div>
                      </div>
                      {!srv.builtIn && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteServer(srv.id);
                          }}
                          className="cursor-pointer rounded p-1 text-red-500 hover:bg-red-500/10"
                          aria-label={t('settings.removeServerAria', { name: srv.name })}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <UiInput
                  value={backendDraft}
                  onChange={(e) => setBackendDraft(e.target.value)}
                  placeholder="https://api.mate.vip or http://192.168.1.10:18080 (empty = proxy)"
                  className="min-w-[240px] flex-1 font-mono"
                />
                <UiButton
                  variant="secondary"
                  size="md"
                  disabled={probingBackend}
                  onClick={() => void runDiagnostics({ backendUrl: normalizeEndpointUrl(backendDraft) })}
                >
                  <Wifi className="h-3.5 w-3.5" />
                  <span>{t('settings.testConnectionBtn')}</span>
                </UiButton>
                <UiButton variant="primary" size="md" onClick={() => void handleApplyBackendUrl()}>
                  <Save className="h-3.5 w-3.5" />
                  <span>{t('settings.applyBackendBtn')}</span>
                </UiButton>
              </div>
            </div>

            {/* Local Rust 4-Port Endpoints */}
            <div className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  <Terminal className="h-3.5 w-3.5 text-emerald-500" />
                  <span>{t('settings.localEngineTitle')}</span>
                </h4>
                <div className="flex items-center gap-2">
                  {isTauriDesktop() && (
                    <UiButton
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        await restartDesktopLocalDaemon();
                        await runDiagnostics();
                      }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{t('settings.restartDaemonBtn')}</span>
                    </UiButton>
                  )}
                  <UiButton variant="secondary" size="sm" onClick={() => void runDiagnostics()}>
                    <RefreshCw className={`h-3.5 w-3.5 ${probingLocal ? 'animate-spin' : ''}`} />
                    <span>{t('settings.probeLocalBtn')}</span>
                  </UiButton>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <label className="space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>Bridge (:8081)</span>
                  <UiInput value={bridgeDraft} onChange={(e) => setBridgeDraft(e.target.value)} className="font-mono" />
                </label>
                <label className="space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>Runtime (:8082)</span>
                  <UiInput value={runtimeDraft} onChange={(e) => setRuntimeDraft(e.target.value)} className="font-mono" />
                </label>
                <label className="space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>Relay (:8083)</span>
                  <UiInput value={relayDraft} onChange={(e) => setRelayDraft(e.target.value)} className="font-mono" />
                </label>
                <label className="space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>MCP Gateway (:8084)</span>
                  <UiInput value={mcpDraft} onChange={(e) => setMcpDraft(e.target.value)} className="font-mono" />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px]"
                  style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  <span className="truncate">{DAEMON_CLI_CMD}</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(DAEMON_CLI_CMD);
                      setCopiedCmd(true);
                      setTimeout(() => setCopiedCmd(false), 1500);
                    }}
                    className="mo-hover shrink-0 cursor-pointer rounded p-1"
                    title={t('models.copyModelId')}
                  >
                    {copiedCmd ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <UiButton variant="secondary" size="sm" onClick={() => void handleResetDefaults()}>
                    {t('models.resetDefaults')}
                  </UiButton>
                  <UiButton variant="primary" size="sm" onClick={() => void handleApplyLocalEndpoints()}>
                    <Save className="h-3.5 w-3.5" />
                    <span>{t('settings.saveEndpointsBtn')}</span>
                  </UiButton>
                </div>
              </div>
            </div>

            {/* Region & Auxiliary Models */}
            <div className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="flex items-center justify-between">
                <h4 className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  <Globe className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
                  <span>{t('settings.regionAndAuxTitle')}</span>
                </h4>
                {prefsError && (
                  <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('settings.offlinePrefsNotice')}
                  </span>
                )}
              </div>

              {regions.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-3">
                  {regions.map((r) => {
                    const selected = r.id === region;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setRegion(r.id)}
                        className="mo-hover cursor-pointer rounded-xl border p-3 text-left text-xs"
                        style={{
                          backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                          borderColor: selected ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                        }}
                      >
                        <div className="font-semibold">{r.name}</div>
                        <div className="mt-1 truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {r.apiBaseUrl}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="grid gap-3 pt-1 sm:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>{t('settings.titleModelLabel')}</span>
                  <UiInput value={titleModel} onChange={(e) => setTitleModel(e.target.value)} />
                </label>
                <label className="space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>{t('settings.compactionModelLabel')}</span>
                  <UiInput value={compactionModel} onChange={(e) => setCompactionModel(e.target.value)} />
                </label>
                <label className="space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>{t('settings.memoryModelLabel')}</span>
                  <UiInput value={memoryModel} onChange={(e) => setMemoryModel(e.target.value)} />
                </label>
                <label className="space-y-1 text-xs">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>{t('settings.utilityModelLabel')}</span>
                  <UiInput value={utilityModel} onChange={(e) => setUtilityModel(e.target.value)} />
                </label>
                <label className="space-y-1 text-xs sm:col-span-2">
                  <span style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('settings.autoCompactThresholdLabel', { pct: thresholdPct })}
                  </span>
                  <input
                    type="range"
                    min={40}
                    max={95}
                    value={thresholdPct}
                    onChange={(e) => setThresholdPct(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs sm:col-span-2">
                  <input
                    type="checkbox"
                    data-testid="settings-auto-resume-toggle"
                    checked={autoResumeInterrupted}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAutoResumeInterrupted(next);
                      setInterruptedTurnAutoResumeEnabled(next);
                    }}
                  />
                  <span style={{ color: 'var(--mo-fg-primary)' }}>
                    {locale.startsWith('zh')
                      ? '应用重启或断流后自动续接未完成任务'
                      : 'Auto-resume unfinished tasks after app restart or disconnect'}
                  </span>
                </label>
              </div>

              <UiButton variant="primary" size="sm" disabled={Boolean(prefsError)} onClick={() => void handleSavePrefs()}>
                <Save className="h-3.5 w-3.5" />
                <span>{t('settings.savePrefsBtn')}</span>
              </UiButton>
            </div>
          </div>
        )}
      </section>

      <SettingsBrowserAutomationSection />

      <SettingsComputerUseSection />

      <SettingsTrustedWorkspacesSection />

      <SettingsNotificationsSection />

      <SettingsCloudInboxAndFeedbackSection />

      <SettingsDesktopUpdateSection />

      <SettingsToolchainsSection />

      <SettingsDiagnosticsSection />

      <UiModal
        open={addServerOpen}
        onClose={() => setAddServerOpen(false)}
        size="md"
        title={t('settings.addServerTitle')}
        subtitle={t('settings.remoteBackendDesc')}
        footer={
          <>
            <UiButton variant="secondary" size="sm" onClick={() => setAddServerOpen(false)}>
              {t('common.cancel')}
            </UiButton>
            <UiButton
              variant="primary"
              size="sm"
              disabled={!newServerName.trim() || !newServerUrl.trim()}
              onClick={handleAddServer}
            >
              {t('common.save')}
            </UiButton>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('settings.serverNameLabel')}
            </span>
            <UiInput
              autoFocus
              value={newServerName}
              onChange={(e) => setNewServerName(e.target.value)}
              placeholder={t('settings.serverNamePlaceholder')}
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('settings.serverBaseUrlLabel')}
            </span>
            <UiInput
              value={newServerUrl}
              onChange={(e) => setNewServerUrl(e.target.value)}
              placeholder="https://api.mate.vip"
              className="font-mono"
            />
          </label>
        </div>
      </UiModal>
    </div>
  );
}
