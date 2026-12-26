import { useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, Check, Copy, Play, RefreshCw, Search, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';
import {
  checkLocalCliUpdates,
  runLocalCliUpdate,
  streamLocalCliTurn,
  type CliUpdateCheckItem,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { UiInput, UiSegmentedControl, UiSelect, UiStatusBadge } from '../../components/ui';
import { saveLocalCliPref, type LocalCliPeerPref } from './modelPrefs';
import { ProviderLogo, resolveCliBrandKey } from './ProviderLogo';
import { ToggleSwitch } from './ModelsViewHelpers';

export function ModelsLocalCliPanel({
  scanningCli,
  onRescanCliPeers,
  cliRegionFilter,
  setCliRegionFilter,
  cliHarnesses,
  filteredCliHarnesses,
  cliPrefs,
  setCliPrefs,
  copiedInstallKind,
  setCopiedInstallKind,
}: {
  isZh?: boolean;
  scanningCli: boolean;
  onRescanCliPeers: () => void;
  cliRegionFilter: 'all' | 'domestic' | 'global' | 'installed';
  setCliRegionFilter: (val: 'all' | 'domestic' | 'global' | 'installed') => void;
  cliHarnesses: LocalCliHarnessInfo[];
  filteredCliHarnesses: LocalCliHarnessInfo[];
  cliPrefs: Record<string, LocalCliPeerPref>;
  setCliPrefs: (next: Record<string, LocalCliPeerPref>) => void;
  copiedInstallKind: string | null;
  setCopiedInstallKind: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  const { t } = useI18n();
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateMap, setUpdateMap] = useState<Record<string, CliUpdateCheckItem>>({});
  const [updatingKind, setUpdatingKind] = useState<string | null>(null);
  const [updateFeedback, setUpdateFeedback] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});
  const [checkError, setCheckError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [acpOnly, setAcpOnly] = useState(false);
  const [testingKind, setTestingKind] = useState<string | null>(null);
  const [batchTesting, setBatchTesting] = useState(false);
  const [batchSummary, setBatchSummary] = useState<{ passed: number; total: number } | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; latencyMs: number; message: string }>
  >({});

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const displayedCliHarnesses = filteredCliHarnesses.filter((peer) => {
    if (acpOnly && !(peer.protocol ?? '').toLowerCase().includes('acp')) return false;
    if (!normalizedQuery) return true;
    const hay = `${peer.displayName ?? ''} ${peer.kind} ${peer.vendor ?? ''} ${peer.protocol ?? ''} ${peer.binary ?? ''}`.toLowerCase();
    return hay.includes(normalizedQuery);
  });

  const handleBatchTestReady = async () => {
    const ready = displayedCliHarnesses.filter(
      (p) => p.available || Boolean(cliPrefs[p.kind]?.customBinaryPath?.trim()),
    );
    if (ready.length === 0) return;
    setBatchTesting(true);
    setBatchSummary({ passed: 0, total: ready.length });
    let passed = 0;
    for (const peer of ready) {
      if (!mountedRef.current) break;
      const ok = await handleQuickTestCli(peer);
      if (ok) passed += 1;
      if (mountedRef.current) setBatchSummary({ passed, total: ready.length });
    }
    if (mountedRef.current) setBatchTesting(false);
  };

  const handleQuickTestCli = async (peer: LocalCliHarnessInfo) => {
    const pref = cliPrefs[peer.kind] ?? {};
    setTestingKind(peer.kind);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    const t0 = performance.now();
    try {
      const summary = await streamLocalCliTurn({
        harnessKind: peer.kind,
        cwd: '.',
        prompt: 'Reply with exactly OK',
        permissionMode: 'plan',
        interactivePermissions: false,
        model: pref.defaultModel || undefined,
        credentialMode: pref.credentialMode ?? 'native',
        binaryPath: pref.customBinaryPath?.trim() || undefined,
        signal: controller.signal,
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      setTestResults((prev) => ({
        ...prev,
        [peer.kind]: {
          ok: true,
          latencyMs,
          message: (summary.finalText || 'OK').trim().slice(0, 80),
        },
      }));
      return true;
    } catch (err) {
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      const msg = err instanceof Error ? err.message : 'Test failed';
      setTestResults((prev) => ({
        ...prev,
        [peer.kind]: {
          ok: false,
          latencyMs,
          message: msg.slice(0, 140),
        },
      }));
      return false;
    } finally {
      window.clearTimeout(timer);
      setTestingKind((cur) => (cur === peer.kind ? null : cur));
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setCheckError(null);
    try {
      const items = await checkLocalCliUpdates();
      const map: Record<string, CliUpdateCheckItem> = {};
      for (const item of items) {
        map[item.kind] = item;
      }
      setUpdateMap(map);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : 'Failed to check CLI updates');
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleRunUpdate = async (kind: string) => {
    setUpdatingKind(kind);
    setUpdateFeedback((prev) => {
      const next = { ...prev };
      delete next[kind];
      return next;
    });
    try {
      const res = await runLocalCliUpdate(kind);
      if (res.ok) {
        setUpdateFeedback((prev) => ({
          ...prev,
          [kind]: {
            ok: true,
            message: t('models.cli.updateSuccess', {
              version: res.newVersion || res.previousVersion || 'latest',
            }),
          },
        }));
        onRescanCliPeers();
        void handleCheckUpdates();
      } else {
        setUpdateFeedback((prev) => ({
          ...prev,
          [kind]: {
            ok: false,
            message: res.error || res.output || `Update failed (${res.command})`,
          },
        }));
      }
    } catch (err) {
      setUpdateFeedback((prev) => ({
        ...prev,
        [kind]: {
          ok: false,
          message: err instanceof Error ? err.message : 'CLI update failed',
        },
      }));
    } finally {
      setUpdatingKind(null);
    }
  };

  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('models.cli.header', { count: cliHarnesses.length })}
          </h2>
          <p className="mt-1 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('models.cli.desc')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="cli-test-all-btn"
            disabled={batchTesting || testingKind !== null || scanningCli}
            onClick={() => void handleBatchTestReady()}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-50"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <Play className={`h-3 w-3 ${batchTesting ? 'animate-pulse' : ''}`} />
            <span>
              {batchTesting
                ? t('models.cli.testingAllBtn')
                : t('models.cli.testAllBtn')}
            </span>
          </button>
          {batchSummary && (
            <span
              data-testid="cli-test-all-summary"
              className="rounded-full px-2.5 py-1 font-mono text-[10.5px] font-medium"
              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-primary)' }}
            >
              {t('models.cli.testAllSummary', { passed: batchSummary.passed, total: batchSummary.total })}
            </span>
          )}
          <button
            type="button"
            data-testid="cli-check-updates-btn"
            disabled={checkingUpdates || scanningCli}
            onClick={() => void handleCheckUpdates()}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-50"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <ArrowUpCircle className={`h-3.5 w-3.5 ${checkingUpdates ? 'animate-pulse' : ''}`} />
            <span>
              {checkingUpdates ? t('models.cli.checkingUpdates') : t('models.cli.checkUpdates')}
            </span>
          </button>
          <button
            type="button"
            disabled={scanningCli}
            onClick={onRescanCliPeers}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-50"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${scanningCli ? 'animate-spin' : ''}`} />
            <span>{t('models.cli.rescan')}</span>
          </button>
        </div>
      </div>
      {checkError && (
        <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-1.5 text-xs text-red-400">
          {checkError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <UiSegmentedControl
          value={cliRegionFilter}
          onChange={setCliRegionFilter}
          options={[
            { id: 'all', label: t('models.cli.filterAll'), count: cliHarnesses.length },
            {
              id: 'installed',
              label: t('models.cli.filterReady'),
              count: cliHarnesses.filter((h) => h.available || Boolean(cliPrefs[h.kind]?.customBinaryPath?.trim())).length,
            },
            {
              id: 'domestic',
              label: t('models.cli.filterDomestic'),
              count: cliHarnesses.filter((h) => h.region === 'domestic').length,
            },
            {
              id: 'global',
              label: t('models.cli.filterGlobal'),
              count: cliHarnesses.filter((h) => h.region !== 'domestic').length,
            },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="cli-filter-acp"
            onClick={() => setAcpOnly((v) => !v)}
            className="mo-hover inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-[11px] font-medium transition-colors"
            style={{
              backgroundColor: acpOnly ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
              borderColor: acpOnly ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
              color: acpOnly ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
            }}
          >
            {t('models.cli.filterAcpOnly')}
          </button>
          <div className="relative min-w-[180px] max-w-[260px] flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
              style={{ color: 'var(--mo-fg-muted)' }}
            />
            <UiInput
              data-testid="cli-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('models.cli.searchPlaceholder')}
              className="h-8 pl-8 pr-7 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                data-testid="cli-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-0.5 hover:opacity-80"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        {displayedCliHarnesses.length === 0 && (
          <div
            className="rounded-xl border border-dashed px-4 py-8 text-center text-xs"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-muted)',
            }}
          >
            {t('models.cli.noSearchMatches')}
          </div>
        )}
        {displayedCliHarnesses.map((peer) => {
          const caps = peer.capabilities;
          const pref = cliPrefs[peer.kind] ?? {};
          const hasCustomPath = Boolean(pref.customBinaryPath?.trim());
          const isReady = peer.available || hasCustomPath;
          const updateInfo = updateMap[peer.kind];
          const feedback = updateFeedback[peer.kind];
          const testResult = testResults[peer.kind];
          const isTesting = testingKind === peer.kind;
          const isUpdating = updatingKind === peer.kind;
          const chatEnabled = isReady && pref.enabled !== false;
          const modelList = peer.defaultModels ?? [];
          const modelOptions = [
            { value: '', label: t('models.cli.autoDefault') },
            ...modelList.map((m) => ({ value: m, label: m })),
          ];
          if (pref.defaultModel && !modelOptions.some((o) => o.value === pref.defaultModel)) {
            modelOptions.push({ value: pref.defaultModel, label: pref.defaultModel });
          }

          return (
            <div
              key={peer.kind}
              className="rounded-xl border p-4"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-composer-bg)',
                    }}
                  >
                    <ProviderLogo
                      brand={resolveCliBrandKey(peer.kind, peer.brandKey)}
                      label={peer.displayName || peer.kind}
                      size={18}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {peer.displayName || peer.kind}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          peer.region === 'domestic'
                            ? 'bg-violet-500/15 text-violet-400'
                            : 'bg-sky-500/15 text-sky-400'
                        }`}
                      >
                        {peer.region === 'domestic'
                          ? t('models.cli.tagDomestic')
                          : t('models.cli.tagGlobal')}
                      </span>
                      <UiStatusBadge
                        active={isReady}
                        label={
                          peer.available
                            ? peer.version || t('models.cli.statusInstalled')
                            : hasCustomPath
                              ? t('models.cli.statusCustomPath')
                              : t('models.cli.statusMissing')
                        }
                      />
                      {isReady && peer.installSource && (
                        <span
                          className="rounded-full border px-2 py-0.5 font-mono text-[10px]"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-bg-canvas)',
                            color: 'var(--mo-fg-muted)',
                          }}
                        >
                          {peer.installSource}
                        </span>
                      )}
                      {isReady && peer.writable === false && (
                        <span
                          className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-500"
                          title={t('models.cli.readOnlyInstallTip')}
                        >
                          {t('models.cli.readOnlyInstall')}
                        </span>
                      )}
                      {isReady && (
                        <span
                          className="rounded-full border px-2 py-0.5 text-[10px] font-medium"
                          style={
                            peer.loggedIn
                              ? {
                                  borderColor: 'var(--mo-border-default)',
                                  backgroundColor: 'var(--mo-pill-bg)',
                                  color: 'var(--mo-fg-secondary)',
                                }
                              : {
                                  borderColor: 'color-mix(in srgb, var(--mo-status-warning) 35%, transparent)',
                                  backgroundColor: 'color-mix(in srgb, var(--mo-status-warning) 10%, transparent)',
                                  color: 'var(--mo-status-warning)',
                                }
                          }
                        >
                          {peer.loggedIn
                            ? peer.authSummary || t('models.cli.authOk')
                            : t('models.cli.authRequired')}
                        </span>
                      )}
                      {isReady && peer.detectedModel && !pref.defaultModel && (
                        <span
                          className="rounded-full border px-2 py-0.5 font-mono text-[10px]"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-bg-canvas)',
                            color: 'var(--mo-fg-secondary)',
                          }}
                        >
                          {t('models.cli.detectedModelTag', { model: peer.detectedModel })}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {peer.vendor ? `${peer.vendor} · ` : ''}
                      {pref.customBinaryPath?.trim() || peer.resolvedPath || `binary: ${peer.binary}`} ·{' '}
                      {peer.protocol || 'stdio'}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {isReady && (
                    <button
                      type="button"
                      data-testid={`cli-test-btn-${peer.kind}`}
                      disabled={isTesting || testingKind !== null}
                      onClick={() => void handleQuickTestCli(peer)}
                      className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10.5px] font-medium disabled:opacity-50"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <Play className={`h-2.5 w-2.5 ${isTesting ? 'animate-pulse' : ''}`} />
                      <span>{isTesting ? t('models.cli.testingBtn') : t('models.cli.testBtn')}</span>
                    </button>
                  )}
                  {isReady && updateInfo?.updateAvailable && updateInfo.latestVersion && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-500">
                      → {updateInfo.latestVersion}
                    </span>
                  )}
                  {isReady && updateInfo && !updateInfo.updateAvailable && updateInfo.latestVersion && (
                    <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                      {t('models.cli.upToDate')}
                    </span>
                  )}
                  {isReady && updateInfo?.updateAvailable && updateInfo.canAutoUpdate && (
                    <button
                      type="button"
                      data-testid={`cli-update-btn-${peer.kind}`}
                      disabled={isUpdating || updatingKind !== null}
                      onClick={() => void handleRunUpdate(peer.kind)}
                      className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[10.5px] font-medium disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--mo-send-bg)',
                        color: 'var(--mo-send-fg)',
                      }}
                    >
                      <ArrowUpCircle className={`h-3 w-3 ${isUpdating ? 'animate-spin' : ''}`} />
                      <span>{isUpdating ? t('models.cli.updatingBtn') : t('models.cli.updateBtn')}</span>
                    </button>
                  )}
                  <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('models.cli.inChatLabel')}
                  </span>
                  <ToggleSwitch
                    checked={chatEnabled}
                    disabled={!isReady}
                    ariaLabel={`Enable ${peer.displayName || peer.kind} in chat`}
                    onChange={(next) => {
                      setCliPrefs(saveLocalCliPref(peer.kind, { enabled: next }));
                    }}
                  />
                </div>
              </div>

              <div
                className="mt-3 grid gap-2 rounded-lg border p-2.5 sm:grid-cols-3"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                }}
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('models.cli.defaultModelLabel')}
                  </div>
                  <UiSelect
                    variant="field"
                    value={pref.defaultModel ?? ''}
                    onChange={(val) => {
                      setCliPrefs(saveLocalCliPref(peer.kind, { defaultModel: val }));
                    }}
                    options={modelOptions}
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('models.cli.credentialLabel')}
                  </div>
                  <UiSelect
                    variant="field"
                    value={pref.credentialMode ?? 'native'}
                    onChange={(val) => {
                      setCliPrefs(
                        saveLocalCliPref(peer.kind, {
                          credentialMode: val === 'bridge' ? 'bridge' : 'native',
                        }),
                      );
                    }}
                    options={[
                      { value: 'native', label: t('models.cli.credNative') },
                      { value: 'bridge', label: t('models.cli.credBridge') },
                    ]}
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('models.cli.customBinaryLabel')}
                  </div>
                  <UiInput
                    value={pref.customBinaryPath ?? ''}
                    onChange={(e) => {
                      setCliPrefs(saveLocalCliPref(peer.kind, { customBinaryPath: e.target.value }));
                    }}
                    placeholder={peer.resolvedPath || `/usr/local/bin/${peer.binary}`}
                    className="h-7 text-[11px] font-mono"
                  />
                </div>
              </div>

              {peer.available && !peer.loggedIn && peer.loginCommand && (
                <div
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-composer-bg)',
                  }}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span style={{ color: 'var(--mo-fg-secondary)' }}>
                      {t('models.cli.loginRequiredPrefix')}
                    </span>
                    <code
                      className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                      style={{
                        backgroundColor: 'var(--mo-pill-bg)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {peer.loginCommand}
                    </code>
                    <span style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('models.cli.orSwitchBridge')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const loginKey = `login:${peer.kind}`;
                      void copyTextToClipboard(peer.loginCommand ?? '');
                      setCopiedInstallKind(loginKey);
                      setTimeout(() => setCopiedInstallKind((cur) => (cur === loginKey ? null : cur)), 1500);
                    }}
                    className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    {copiedInstallKind === `login:${peer.kind}` ? (
                      <Check className="h-3 w-3" style={{ color: 'var(--mo-fg-primary)' }} />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>
                      {copiedInstallKind === `login:${peer.kind}`
                        ? t('models.cli.copiedLogin')
                        : t('models.cli.copyLogin')}
                    </span>
                  </button>
                </div>
              )}

              {!peer.available && peer.installHint && (
                <div
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-composer-bg)',
                  }}
                >
                  <code className="truncate font-mono" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {peer.installHint}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextToClipboard(peer.installHint ?? '');
                      setCopiedInstallKind(peer.kind);
                      setTimeout(() => setCopiedInstallKind((cur) => (cur === peer.kind ? null : cur)), 1500);
                    }}
                    className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium"
                    style={{ color: 'var(--mo-accent-primary)' }}
                  >
                    {copiedInstallKind === peer.kind ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>
                      {copiedInstallKind === peer.kind
                        ? t('models.cli.copiedInstall')
                        : t('models.cli.copyInstall')}
                    </span>
                  </button>
                </div>
              )}

              {caps && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {caps.streaming && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Stream</span>}
                  {caps.tools && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Tools</span>}
                  {caps.resume && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Session Resume</span>}
                  {caps.planMode && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Plan Mode</span>}
                  {caps.effort && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Effort</span>}
                  {caps.worktrees && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Worktree</span>}
                  {caps.customBaseUrl && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Custom Bridge URL</span>}
                  {caps.cancel && <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>Kill/Cancel</span>}
                </div>
              )}
              {testResult && (
                <div
                  data-testid={`cli-test-result-${peer.kind}`}
                  className={`mt-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                    testResult.ok
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-500'
                      : 'border-red-500/35 bg-red-500/10 text-red-400'
                  }`}
                >
                  {testResult.ok
                    ? t('models.cli.testOk', { ms: testResult.latencyMs, reply: testResult.message })
                    : t('models.cli.testFailed', { ms: testResult.latencyMs, error: testResult.message })}
                </div>
              )}
              {updateInfo && !updateInfo.canAutoUpdate && (updateInfo.readOnlyReason || updateInfo.updateCommand) && (
                <div
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-composer-bg)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    {updateInfo.readOnlyReason && (
                      <div>{t('models.cli.readOnlyExplain', { reason: updateInfo.readOnlyReason })}</div>
                    )}
                    {updateInfo.updateCommand && (
                      <code className="block truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-primary)' }}>
                        {updateInfo.updateCommand}
                      </code>
                    )}
                  </div>
                  {updateInfo.updateCommand && (
                    <button
                      type="button"
                      onClick={() => {
                        const key = `upd:${peer.kind}`;
                        void copyTextToClipboard(updateInfo.updateCommand ?? '');
                        setCopiedInstallKind(key);
                        setTimeout(() => setCopiedInstallKind((cur) => (cur === key ? null : cur)), 1500);
                      }}
                      className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                    >
                      {copiedInstallKind === `upd:${peer.kind}` ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{t('models.cli.copyUpdateCmd')}</span>
                    </button>
                  )}
                </div>
              )}
              {feedback && (
                <div
                  className={`mt-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                    feedback.ok
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-500'
                      : 'border-red-500/35 bg-red-500/10 text-red-400'
                  }`}
                >
                  {feedback.message}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
