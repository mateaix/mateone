import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  ExternalLink,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  Radar,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { ENTERPRISE_EVENT_NAME, type EnterpriseRealtimeEvent } from '../../lib/enterpriseEventStream';
import { shouldUseLocalWorkspaceStore } from '../../lib/localWorkspaceStore';
import { compareModelNames, readFavoriteModels, toggleFavoriteModel } from '../workspace/modelPickerState';
import {
  discoverLocalModelsDualPlane,
  probeLocalServices,
  probeProviderDualPlane,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { useI18n } from '../../i18n';
import { UiButton, UiInput, UiModal } from '../../components/ui';
import { SetupConciergeCard } from '../../components/SetupConciergeCard';
import { ProviderLogo } from './ProviderLogo';
import { SmartRoutingPane } from './SmartRoutingPane';
import { CloudCommercePanel } from './CloudCommercePanel';
import { AddProviderModal } from './AddProviderModal';
import { FileImportModal, LocalAppImportModal, ShareLinkModal } from './ProviderImportModals';
import { ModelAdvancedModal } from './ModelAdvancedModal';
import {
  matchSessionsForProvider,
  ProviderTasksModal,
  type ProviderSessionSummary,
} from './ProviderTasksModal';
import { SubscriptionModal } from './SubscriptionModal';
import {
  applyModelOverride,
  CLI_PREFS_EVENT,
  PREF_ADDED_MODELS_KEY,
  PREF_EFFORT_KEY,
  PREF_FAST_KEY,
  PREF_HIDDEN_KEY,
  PREF_ORDER_KEY,
  PREF_OVERRIDES_KEY,
  PREF_REMOTE_KEY,
  readJsonMap,
  readLocalCliPrefs,
  writeJsonMap,
  type LocalCliPeerPref,
  type ManualModelEntry,
  type ModelOverride,
} from './modelPrefs';
import {
  CURATED_RAIL_IDS,
  inferVendorLabel,
  parseModelsJsonArray,
  type AccountWalletView,
  type CreditLedgerEntryView,
  type CustomProviderView,
  type DiscoveredLocalModel,
  type LocalDiscoveryReport,
  type ManagedCloudModelView,
  type ModelCatalogView,
  type ModelDescriptor,
  type ProbeProviderResult,
  type ProviderDescriptor,
  type SubscriptionView,
  type UsageSummaryView,
} from './types';
import {
  flattenSessions,
  type InboxGroupedResponse,
  type UnifiedProviderEntry,
} from './ModelsViewHelpers';
import { ModelsLeftRail } from './ModelsLeftRail';
import {
  disambiguateMagpieSuppliers,
  localModelIdentityKey,
  readCustomLocalEndpoints,
  readPersistedProbedModels,
  toModelDescriptorFromDiscovered,
  writePersistedProbedModels,
} from './magpieSource';
import { ModelsLocalCliPanel } from './ModelsLocalCliPanel';
import { ModelsProviderListSection } from './ModelsProviderListSection';
import {
  ModelsProviderWalletAndCallouts,
  ModelsSubscriptionAndShareSection,
} from './ModelsProviderExtras';

export function ModelsView({ onOpenSession }: { onOpenSession?: (sessionId: string) => void } = {}) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const [catalog, setCatalog] = useState<ModelCatalogView | null>(null);
  const [subscriptions, setSubscriptions] = useState<SubscriptionView[]>([]);
  const [usage, setUsage] = useState<UsageSummaryView | null>(null);
  const [localReport, setLocalReport] = useState<LocalDiscoveryReport | null>(null);
  const [wallet, setWallet] = useState<AccountWalletView | null>(null);
  const [ledger, setLedger] = useState<CreditLedgerEntryView[]>([]);
  const [managedModels, setManagedModels] = useState<ManagedCloudModelView[]>([]);
  const [cliHarnesses, setCliHarnesses] = useState<LocalCliHarnessInfo[]>([]);
  const [cliPrefs, setCliPrefs] = useState<Record<string, LocalCliPeerPref>>(() =>
    readLocalCliPrefs(),
  );
  const [cliRegionFilter, setCliRegionFilter] = useState<'all' | 'installed' | 'domestic' | 'global'>('all');
  const [copiedInstallKind, setCopiedInstallKind] = useState<string | null>(null);
  const [recharging, setRecharging] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [scanningCli, setScanningCli] = useState(false);
  const [activeSessions, setActiveSessions] = useState<ProviderSessionSummary[]>([]);
  const [probedModelsByKey, setProbedModelsByKey] = useState<Record<string, DiscoveredLocalModel[]>>(
    () => readPersistedProbedModels(),
  );
  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [probingKey, setProbingKey] = useState<string | null>(null);

  // Rail & selection
  const [railOrder, setRailOrder] = useState<string[]>(() =>
    readJsonMap<string[]>(PREF_ORDER_KEY, [...CURATED_RAIL_IDS]),
  );
  const [selectedRailKey, setSelectedRailKey] = useState<string>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tab') === 'routing'
      ? '__routing__'
      : 'openai',
  );
  useEffect(() => {
    const onPop = () => {
      if (new URLSearchParams(window.location.search).get('tab') === 'routing') setSelectedRailKey('__routing__');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [providerSearch, setProviderSearch] = useState('');

  // Persisted model & provider preferences
  const [fastModeMap, setFastModeMap] = useState<Record<string, boolean>>(() =>
    readJsonMap<Record<string, boolean>>(PREF_FAST_KEY, { openai: true, 'mateone-personal': true }),
  );
  const [remoteBuiltinMap, setRemoteBuiltinMap] = useState<Record<string, boolean>>(() =>
    readJsonMap<Record<string, boolean>>(PREF_REMOTE_KEY, {}),
  );
  const [hiddenMap, setHiddenMap] = useState<Record<string, boolean>>(() =>
    readJsonMap<Record<string, boolean>>(PREF_HIDDEN_KEY, {}),
  );
  const [effortMap, setEffortMap] = useState<Record<string, string>>(() =>
    readJsonMap<Record<string, string>>(PREF_EFFORT_KEY, {}),
  );
  const [overridesMap, setOverridesMap] = useState<Record<string, ModelOverride>>(() =>
    readJsonMap<Record<string, ModelOverride>>(PREF_OVERRIDES_KEY, {}),
  );
  const [addedModelsMap, setAddedModelsMap] = useState<Record<string, ManualModelEntry[]>>(() =>
    readJsonMap<Record<string, ManualModelEntry[]>>(PREF_ADDED_MODELS_KEY, {}),
  );

  // Subscriptions UI state
  const [subsExpanded, setSubsExpanded] = useState(true);
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<SubscriptionView | null>(null);
  const [subDefaultProvider, setSubDefaultProvider] = useState('openai');
  const [failoverWinnerId, setFailoverWinnerId] = useState<string | null>(null);
  const [testingFailover, setTestingFailover] = useState(false);

  // Model table filters & menus
  const [kindFilter, setKindFilter] = useState<'all' | 'chat' | 'image' | 'thinking' | 'favorites'>('all');
  const [groupMode, setGroupMode] = useState<'vendor' | 'modality' | 'flat'>('vendor');
  const [modelSearch, setModelSearch] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [manageOpen, setManageOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  // Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addInitialPreset, setAddInitialPreset] = useState<ProviderDescriptor | null>(null);
  const [editingProvider, setEditingProvider] = useState<CustomProviderView | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [conciergeOpen, setConciergeOpen] = useState(false);
  const [showAllCatalogInRail, setShowAllCatalogInRail] = useState(false);
  const [fileImportOpen, setFileImportOpen] = useState(false);
  const [localImportOpen, setLocalImportOpen] = useState(false);
  const [tasksModalOpen, setTasksModalOpen] = useState(false);
  const [advancedModel, setAdvancedModel] = useState<ModelDescriptor | null>(null);

  // Manual "+ Add Model" modal state
  const [addModelOpen, setAddModelOpen] = useState(false);
  const [newModelId, setNewModelId] = useState('');
  const [newModelAlias, setNewModelAlias] = useState('');
  const [newModelContext, setNewModelContext] = useState('128000');
  const [savingNewModel, setSavingNewModel] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const cat = await apiRequest<ModelCatalogView>('/api/v1/models/catalog');
      const extraEps = readCustomLocalEndpoints(cat.customProviders ?? []);
      const [subs, usg, inboxRes, w, led, mcm] = await Promise.all([
        apiRequest<SubscriptionView[]>('/api/v1/models/subscriptions'),
        apiRequest<UsageSummaryView>('/api/v1/models/usage/summary'),
        apiRequest<InboxGroupedResponse>('/api/v1/sessions/inbox').catch(() => ({})),
        apiRequest<AccountWalletView>('/api/v1/billing/wallet').catch(() => null),
        apiRequest<CreditLedgerEntryView[]>('/api/v1/billing/ledger?limit=20').catch(() => []),
        apiRequest<ManagedCloudModelView[]>('/api/v1/billing/managed-models?onlyConfigured=true').catch(() => []),
      ]);
      setCatalog(cat); setSubscriptions(subs); setUsage(usg); setActiveSessions(flattenSessions(inboxRes));
      setWallet(w); setLedger(led); setManagedModels(mcm); setLoading(false);
      void discoverLocalModelsDualPlane(undefined, extraEps.length > 0 ? extraEps : undefined)
        .then((r) => setLocalReport(r.report)).catch(() => setLocalReport({ endpoints: [], models: [] }));
      setScanningCli(true);
      void probeLocalServices().then((p) => setCliHarnesses(p.harnesses ?? [])).catch(() => setCliHarnesses([]))
        .finally(() => setScanningCli(false));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onEnterpriseEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<EnterpriseRealtimeEvent>).detail;
      if (detail?.topic === 'enterprise.models.updated') {
        void loadAll();
      }
    };
    window.addEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
    return () => window.removeEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
  }, [loadAll]);

  const favoriteSet = useMemo(() => {
    const s = new Set<string>();
    for (const f of catalog?.favorites ?? []) {
      s.add(`${f.providerId}:${f.modelId}`);
    }
    return s;
  }, [catalog]);

  const buildBuiltinEntry = useCallback(
    (bp: ProviderDescriptor): UnifiedProviderEntry => {
      const pid = bp.id;
      const localModels = localReport?.models ?? [];
      const localEndpoints = localReport?.endpoints ?? [];
      const runtimeMatches = localModels.filter(
        (m) => m.runtime.toLowerCase() === pid || (pid === 'magpie' && m.runtime === 'magpie'),
      );
      const probed = probedModelsByKey[pid] ?? [];
      const dynamicSource = runtimeMatches.length > 0 ? runtimeMatches : probed;
      const supplierMap = disambiguateMagpieSuppliers(dynamicSource);
      const dynamicDescriptors: ModelDescriptor[] = dynamicSource.map((dm) =>
        toModelDescriptorFromDiscovered(
          dm,
          pid,
          pid,
          supplierMap.get(localModelIdentityKey(dm)),
        ),
      );
      const mergedModels = dynamicDescriptors.length > 0 ? dynamicDescriptors : (bp.models ?? []);
      const epReachable = localEndpoints.some(
        (ep) => ep.runtime.toLowerCase() === pid && ep.reachable,
      );
      const hasSub = subscriptions.some(
        (s) => s.providerType.toLowerCase().includes(pid.split('-')[0]) && s.enabled,
      );
      const manualEntries = addedModelsMap[pid] ?? [];
      const seenIds = new Set(mergedModels.map((m) => m.id));
      const extraManual: ModelDescriptor[] = manualEntries
        .filter((entry) => !seenIds.has(entry.id))
        .map((entry) => ({
          id: entry.id,
          displayName: entry.displayName || entry.id,
          providerId: pid,
          vendor: inferVendorLabel(entry.id, pid),
          modality: 'chat',
          thinking: true,
          effortLevels: ['low', 'medium', 'high'],
          defaultEffort: 'high',
          contextWindow: entry.contextWindow ?? 128000,
        }));

      return {
        key: pid,
        kind: 'builtin',
        title: locale.startsWith('en') && bp.nameEn ? bp.nameEn : bp.name,
        subtitle: pid === 'magpie' ? `Magpie Local Router · ${bp.defaultBaseUrl}` : bp.defaultBaseUrl,
        badgeText: pid === 'openai' ? 'ChatGPT Pro / API' : pid === 'magpie' ? 'Local Router' : undefined,
        brand: bp.brandKind || pid,
        protocol: bp.protocol,
        baseUrl: bp.defaultBaseUrl,
        docsUrl: bp.docsUrl,
        isLocal: Boolean(bp.isLocal),
        connected: epReachable || hasSub || probed.length > 0,
        supportsFastMode: Boolean(bp.supportsFastMode || pid === 'openai' || pid === 'anthropic'),
        supportsSubscription: Boolean(
          bp.supportsSubscription || pid === 'openai' || pid === 'anthropic' || pid === 'google',
        ),
        shareEnabled: Boolean(remoteBuiltinMap[pid]),
        models: [...mergedModels, ...extraManual],
        builtin: bp,
        runtimes: bp.runtimes,
      };
    },
    [addedModelsMap, localReport, locale, probedModelsByKey, remoteBuiltinMap, subscriptions],
  );

  // Build unified provider list for rail items + user's saved custom/shared providers
  const providerEntries = useMemo<UnifiedProviderEntry[]>(() => {
    const builtins = catalog?.builtinProviders ?? [];
    const byId = new Map(builtins.map((p) => [p.id, p]));
    const list: UnifiedProviderEntry[] = [];

    const appendManualModels = (providerKey: string, base: ModelDescriptor[]): ModelDescriptor[] => {
      const manualEntries = addedModelsMap[providerKey] ?? [];
      if (manualEntries.length === 0) return base;
      const seen = new Set(base.map((m) => m.id));
      const extra: ModelDescriptor[] = [];
      for (const entry of manualEntries) {
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
        extra.push({
          id: entry.id,
          displayName: entry.displayName || entry.id,
          providerId: providerKey,
          vendor: inferVendorLabel(entry.id, providerKey),
          modality: 'chat',
          thinking: true,
          effortLevels: ['low', 'medium', 'high'],
          defaultEffort: 'high',
          contextWindow: entry.contextWindow ?? 128000,
        });
      }
      return [...base, ...extra];
    };

    // 1. MateOne AI Cloud / Personal SaaS virtual source (only admin-configured models when connected to Boot)
    const configuredCloudModels = managedModels.filter((m) => m.enabled && m.configured);
    const cloudModelsFromBoot: ModelDescriptor[] = configuredCloudModels.map((m) => ({
      id: m.modelId,
      displayName: m.displayName,
      providerId: 'mateone-personal',
      vendor: m.vendor.toUpperCase(),
      modality: 'chat',
      vision: m.supportsVision,
      toolUse: true,
      thinking: m.supportsThinking,
      effortLevels: m.supportsThinking ? ['low', 'medium', 'high'] : [],
      defaultEffort: m.supportsThinking ? 'high' : null,
      contextWindow: m.contextWindow,
      inputCostPerMtok: m.inputCostPerMtokMicros / 1_000_000,
      outputCostPerMtok: m.outputCostPerMtokMicros / 1_000_000,
    }));
    const personalModels: ModelDescriptor[] =
      cloudModelsFromBoot.length > 0
        ? cloudModelsFromBoot
        : !shouldUseLocalWorkspaceStore()
          ? []
          : [
              ...(byId.get('anthropic')?.models?.slice(0, 6) ?? []),
              ...(byId.get('openai')?.models?.slice(0, 6) ?? []),
              ...(byId.get('google')?.models?.slice(0, 4) ?? []),
              ...(byId.get('deepseek')?.models ?? []),
            ];
    const walletBadge = wallet
      ? `$${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)} · ${(wallet.planTier || 'starter').toUpperCase()}`
      : 'SaaS';
    list.push({
      key: 'mateone-personal',
      kind: 'personal',
      title: t('models.cloudTitle'),
      subtitle: t('models.cloudSubtitle'),
      badgeText: walletBadge,
      brand: 'mateone',
      protocol: 'multi',
      baseUrl: 'boot://mateone-cloud',
      isLocal: false,
      connected: Boolean(wallet && wallet.balanceUsdMicros > 0),
      supportsFastMode: true,
      supportsSubscription: true,
      shareEnabled: Boolean(remoteBuiltinMap['mateone-personal']),
      models: appendManualModels('mateone-personal', personalModels),
    });

    // 2. Curated flagship lineup
    const curatedBuiltinIds = [
      'openai',
      'magpie',
      'anthropic',
      'google',
      'deepseek',
      'xai',
      'openrouter',
      'zhipu-glm-cn',
      'moonshot-kimi-cn',
      'aliyun-bailian-coding',
      'minimax-cn',
      'volcengine-agent-plan',
      'siliconflow-cn',
      'ollama',
    ];
    for (const pid of curatedBuiltinIds) {
      const bp = byId.get(pid);
      if (bp) {
        list.push(buildBuiltinEntry(bp));
      }
    }

    // 3. Saved custom providers (owned by caller)
    for (const cp of catalog?.customProviders ?? []) {
      const probed = probedModelsByKey[cp.id] ?? [];
      const savedIds = parseModelsJsonArray(cp.modelsJson);
      const supplierMap = disambiguateMagpieSuppliers(probed);
      const models: ModelDescriptor[] =
        probed.length > 0
          ? probed.map((dm) =>
              toModelDescriptorFromDiscovered(
                dm,
                cp.id,
                cp.name,
                supplierMap.get(localModelIdentityKey(dm)),
              ),
            )
          : savedIds.map((mid) => ({
              id: mid,
              displayName: mid,
              providerId: cp.id,
              vendor: inferVendorLabel(mid, cp.name),
              modality: 'chat',
              thinking: true,
              effortLevels: ['low', 'medium', 'high'],
              defaultEffort: 'high',
              contextWindow: 128000,
            }));

      const isMagpieCustom =
        cp.baseUrl.includes(':3425') || cp.name.toLowerCase().includes('magpie');
      list.push({
        key: cp.id,
        kind: 'custom',
        title: cp.name,
        subtitle: `${cp.protocolType} · ${cp.baseUrl}`,
        badgeText: isMagpieCustom ? 'Magpie' : cp.protocolType,
        brand: isMagpieCustom ? 'magpie' : cp.name,
        protocol: cp.protocolType,
        baseUrl: cp.baseUrl,
        isLocal: cp.baseUrl.includes('127.0.0.1') || cp.baseUrl.includes('localhost'),
        connected: cp.enabled,
        supportsFastMode: true,
        supportsSubscription: false,
        shareEnabled: cp.shareEnabled,
        models: appendManualModels(cp.id, models),
        custom: cp,
      });
    }

    // 4. Shared providers received from teammates
    for (const sp of catalog?.sharedProviders ?? []) {
      const savedIds = parseModelsJsonArray(sp.modelsJson);
      list.push({
        key: sp.id,
        kind: 'shared',
        title: sp.name,
        subtitle: `${t('models.sharedSourceBadge')} · ${sp.protocolType}`,
        badgeText: t('models.sharedSourceBadge'),
        brand: sp.name,
        protocol: sp.protocolType,
        baseUrl: sp.baseUrl,
        isLocal: false,
        connected: sp.enabled,
        supportsFastMode: false,
        supportsSubscription: false,
        shareEnabled: true,
        models: savedIds.map((mid) => ({
          id: mid,
          displayName: mid,
          providerId: sp.id,
          vendor: inferVendorLabel(mid, sp.name),
          modality: 'chat',
          contextWindow: 128000,
        })),
        custom: sp,
      });
    }

    // Sort by persisted drag order
    const rank = new Map(railOrder.map((id, i) => [id, i]));
    return [...list].sort((a, b) => {
      const ra = rank.get(a.key) ?? 999;
      const rb = rank.get(b.key) ?? 999;
      return ra - rb;
    });
  }, [addedModelsMap, catalog, isZh, localReport, locale, managedModels, probedModelsByKey, railOrder, remoteBuiltinMap, subscriptions, t, wallet]);

  const catalogExtraEntries = useMemo<UnifiedProviderEntry[]>(() => {
    const primaryIds = new Set(providerEntries.map((p) => p.key));
    return (catalog?.builtinProviders ?? [])
      .filter((bp) => bp.id !== 'custom' && !primaryIds.has(bp.id))
      .map((bp) => buildBuiltinEntry(bp));
  }, [buildBuiltinEntry, catalog, providerEntries]);

  const filteredRailProviders = useMemo(() => {
    const q = providerSearch.trim().toLowerCase();
    if (!q) return providerEntries;
    return providerEntries.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q) ||
        item.protocol.toLowerCase().includes(q),
    );
  }, [providerEntries, providerSearch]);

  const filteredCatalogExtra = useMemo(() => {
    const q = providerSearch.trim().toLowerCase();
    if (!q) return catalogExtraEntries;
    return catalogExtraEntries.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.builtin?.nameEn ?? '').toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q) ||
        item.protocol.toLowerCase().includes(q),
    );
  }, [catalogExtraEntries, providerSearch]);

  const selectedEntry = useMemo(
    () =>
      providerEntries.find((e) => e.key === selectedRailKey) ??
      catalogExtraEntries.find((e) => e.key === selectedRailKey) ??
      providerEntries[0] ??
      null,
    [catalogExtraEntries, providerEntries, selectedRailKey],
  );

  const tasksForSelected = useMemo(() => {
    if (!selectedEntry) return [];
    return matchSessionsForProvider(
      {
        key: selectedEntry.key,
        kind: selectedEntry.kind,
        title: selectedEntry.title,
        customId: selectedEntry.custom?.id,
        models: selectedEntry.models,
      },
      activeSessions,
    );
  }, [selectedEntry, activeSessions]);

  const manualIdsForSelected = useMemo(() => {
    if (!selectedEntry) return new Set<string>();
    const list = addedModelsMap[selectedEntry.key] ?? [];
    return new Set(list.map((m) => m.id));
  }, [addedModelsMap, selectedEntry]);

  // Filter & group models for selected provider (applying local overrides)
  const activeModels = selectedEntry?.models ?? [];

  const decoratedModels = useMemo(() => {
    if (!selectedEntry) return [];
    return activeModels.map((m) => ({
      raw: m,
      ...applyModelOverride(selectedEntry.key, m, overridesMap, effortMap),
    }));
  }, [activeModels, effortMap, overridesMap, selectedEntry]);

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return decoratedModels.filter(({ effective }) => {
      const mod = (effective.modality || 'chat').toLowerCase();
      if (kindFilter === 'chat' && mod !== 'chat') return false;
      if (kindFilter === 'image' && mod !== 'image') return false;
      if (kindFilter === 'thinking' && !effective.thinking) return false;
      if (kindFilter === 'favorites' && !favoriteSet.has(`${selectedEntry?.key}:${effective.id}`)) return false;
      if (!q) return true;
      return (
        effective.id.toLowerCase().includes(q) ||
        (effective.displayName ?? '').toLowerCase().includes(q) ||
        (effective.vendor ?? '').toLowerCase().includes(q)
      );
    });
  }, [decoratedModels, favoriteSet, kindFilter, modelSearch, selectedEntry?.key]);

  const groupedModels = useMemo(() => {
    if (groupMode === 'flat') {
      return [{ groupKey: 'ALL', title: selectedEntry?.title?.toUpperCase() ?? 'ALL', items: filteredModels }];
    }
    const buckets = new Map<string, typeof filteredModels>();
    for (const item of filteredModels) {
      const m = item.effective;
      const key =
        groupMode === 'modality'
          ? (m.modality || 'chat').toUpperCase()
          : (m.vendor || inferVendorLabel(m.id, selectedEntry?.title || 'OTHER')).toUpperCase();
      const arr = buckets.get(key) ?? [];
      arr.push(item);
      buckets.set(key, arr);
    }
    return Array.from(buckets.entries()).map(([groupKey, items]) => ({
      groupKey,
      title: groupKey,
      items: [...items].sort((a, b) =>
        compareModelNames(
          { id: a.effective.id, name: a.effective.displayName },
          { id: b.effective.id, name: b.effective.displayName },
        ),
      ),
    }));
  }, [filteredModels, groupMode, selectedEntry?.title]);

  const handleReorderRail = (sourceKey: string, targetKey: string) => {
    if (!sourceKey || sourceKey === targetKey) return;
    const keys = providerEntries.map((e) => e.key);
    const fromIdx = keys.indexOf(sourceKey);
    const toIdx = keys.indexOf(targetKey);
    if (fromIdx < 0 || toIdx < 0) return;
    keys.splice(fromIdx, 1);
    keys.splice(toIdx, 0, sourceKey);
    setRailOrder(keys);
    writeJsonMap(PREF_ORDER_KEY, keys);
  };

  const handleProbeSelected = async (entry: UnifiedProviderEntry) => {
    setProbingKey(entry.key);
    setStatusMessage(null);
    const t0 = performance.now();
    try {
      if (entry.key === 'mateone-personal') {
        const fresh = await apiRequest<ManagedCloudModelView[]>(
          '/api/v1/billing/managed-models?onlyConfigured=true',
        );
        const latencyMs = Math.max(1, Math.round(performance.now() - t0));
        setManagedModels(fresh);
        const ready = fresh.filter((m) => m.enabled && m.configured);
        setStatusMessage(
          ready.length > 0
            ? `${entry.title}: ${t('models.probeReachable')} · ${ready.length} ${t('models.modelsUnit')} · ${latencyMs} ms`
            : `${entry.title}: ${t('models.probeUnreachable')} · 0 ${t('models.modelsUnit')} · ${latencyMs} ms`,
        );
        return;
      }
      const { result: res } = await probeProviderDualPlane({
        providerId: entry.custom?.id,
        baseUrl: entry.baseUrl,
        protocol: entry.protocol,
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      if (res.models && res.models.length > 0) {
        setProbedModelsByKey(
          writePersistedProbedModels(entry.key, res.models, entry.custom, res.detectedProtocol, apiRequest),
        );
      }
      setStatusMessage(
        res.reachable
          ? `${entry.title}: ${t('models.probeReachable')} · ${res.modelsCount} ${t('models.modelsUnit')} · ${latencyMs} ms`
          : `${entry.title}: ${t('models.probeUnreachable')} (${res.detectedProtocol}) · ${latencyMs} ms`,
      );
    } catch (e) {
      setStatusMessage(e instanceof Error ? e.message : 'Probe failed');
    } finally {
      setProbingKey(null);
    }
  };

  const handleToggleCustomConnected = async (entry: UnifiedProviderEntry) => {
    if (!entry.custom || !entry.custom.ownedByCaller) return;
    const cp = entry.custom;
    await apiRequest(`/api/v1/models/providers/${cp.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        name: cp.name,
        protocolType: cp.protocolType,
        baseUrl: cp.baseUrl,
        modelsJson: cp.modelsJson,
        shareEnabled: cp.shareEnabled,
        enabled: !cp.enabled,
      }),
    });
    await loadAll();
  };

  const handleToggleShare = async (entry: UnifiedProviderEntry, next: boolean) => {
    if (entry.custom && entry.custom.ownedByCaller) {
      await apiRequest(`/api/v1/models/providers/${entry.custom.id}/share`, {
        method: 'PUT',
        body: JSON.stringify({ shareEnabled: next }),
      });
      await loadAll();
    } else {
      const updated = { ...remoteBuiltinMap, [entry.key]: next };
      setRemoteBuiltinMap(updated);
      writeJsonMap(PREF_REMOTE_KEY, updated);
    }
  };

  const handleToggleFavorite = async (providerId: string, modelId: string) => {
    const isFav = favoriteSet.has(`${providerId}:${modelId}`);
    if (isFav) {
      await apiRequest(
        `/api/v1/models/favorites?providerId=${encodeURIComponent(providerId)}&modelId=${encodeURIComponent(modelId)}`,
        { method: 'DELETE' },
      );
    } else {
      await apiRequest('/api/v1/models/favorites', {
        method: 'POST',
        body: JSON.stringify({ providerId, modelId }),
      });
    }
    const pickerKey =
      providerId === 'mateone-personal'
        ? `cloud::${modelId}`
        : selectedEntry?.custom?.id === providerId
          ? `custom::${providerId}::${modelId}`
          : null;
    if (pickerKey) {
      const currentFavs = readFavoriteModels();
      const shouldExist = !isFav;
      if (currentFavs.includes(pickerKey) !== shouldExist) {
        toggleFavoriteModel(pickerKey);
      }
    }
    window.dispatchEvent(new CustomEvent('mateone:model-prefs-updated'));
    await loadAll();
  };

  const handleToggleModelVisible = (providerKey: string, modelId: string, nextVisible: boolean) => {
    const composite = `${providerKey}::${modelId}`;
    const updated = { ...hiddenMap };
    if (nextVisible) {
      delete updated[composite];
    } else {
      updated[composite] = true;
    }
    setHiddenMap(updated);
    writeJsonMap(PREF_HIDDEN_KEY, updated);
    window.dispatchEvent(new CustomEvent('mateone:model-prefs-updated'));
  };

  const handleBulkVisibility = (mode: 'show' | 'hide' | 'reset') => {
    if (!selectedEntry) return;
    const updated = { ...hiddenMap };
    for (const m of activeModels) {
      const k = `${selectedEntry.key}::${m.id}`;
      if (mode === 'show' || mode === 'reset') {
        delete updated[k];
      } else {
        updated[k] = true;
      }
    }
    setHiddenMap(updated);
    writeJsonMap(PREF_HIDDEN_KEY, updated);
    window.dispatchEvent(new CustomEvent('mateone:model-prefs-updated'));
    setManageOpen(false);
  };

  const handleCycleEffort = (providerKey: string, m: ModelDescriptor) => {
    const levels = m.effortLevels && m.effortLevels.length > 0 ? m.effortLevels : ['low', 'medium', 'high'];
    const composite = `${providerKey}::${m.id}`;
    const current = effortMap[composite] ?? m.defaultEffort ?? 'high';
    const idx = levels.indexOf(current);
    const next = levels[(idx + 1) % levels.length];
    const updated = { ...effortMap, [composite]: next };
    setEffortMap(updated);
    writeJsonMap(PREF_EFFORT_KEY, updated);
    window.dispatchEvent(new CustomEvent('mateone:model-prefs-updated'));
  };

  const handleSaveModelOverride = (
    providerKey: string,
    modelId: string,
    nextOverride: ModelOverride | null,
    nextEffort: string | null,
  ) => {
    const composite = `${providerKey}::${modelId}`;
    const updatedOverrides = { ...overridesMap };
    if (nextOverride) {
      updatedOverrides[composite] = nextOverride;
    } else {
      delete updatedOverrides[composite];
    }
    setOverridesMap(updatedOverrides);
    writeJsonMap(PREF_OVERRIDES_KEY, updatedOverrides);

    const updatedEffort = { ...effortMap };
    if (nextEffort) {
      updatedEffort[composite] = nextEffort;
    } else {
      delete updatedEffort[composite];
    }
    setEffortMap(updatedEffort);
    writeJsonMap(PREF_EFFORT_KEY, updatedEffort);
  };

  const handleAddManualModel = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedEntry || !newModelId.trim()) return;
    const trimmedId = newModelId.trim();
    const parsedCtx = Number(newModelContext);
    const validCtx = Number.isFinite(parsedCtx) && parsedCtx > 0 ? Math.round(parsedCtx) : 128000;
    setSavingNewModel(true);
    try {
      if (selectedEntry.custom && selectedEntry.custom.ownedByCaller) {
        const cp = selectedEntry.custom;
        const currentIds = parseModelsJsonArray(cp.modelsJson);
        if (!currentIds.includes(trimmedId)) {
          await apiRequest(`/api/v1/models/providers/${cp.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              name: cp.name,
              protocolType: cp.protocolType,
              baseUrl: cp.baseUrl,
              modelsJson: JSON.stringify([...currentIds, trimmedId]),
              shareEnabled: cp.shareEnabled,
              enabled: cp.enabled,
            }),
          });
          await loadAll();
        }
        if (newModelAlias.trim() || validCtx !== 128000) {
          handleSaveModelOverride(
            selectedEntry.key,
            trimmedId,
            {
              displayName: newModelAlias.trim() || undefined,
              contextWindow: validCtx !== 128000 ? validCtx : undefined,
            },
            null,
          );
        }
      } else {
        const currentList = addedModelsMap[selectedEntry.key] ?? [];
        const filteredList = currentList.filter((m) => m.id !== trimmedId);
        const nextList = [
          ...filteredList,
          { id: trimmedId, displayName: newModelAlias.trim() || undefined, contextWindow: validCtx },
        ];
        const updated = { ...addedModelsMap, [selectedEntry.key]: nextList };
        setAddedModelsMap(updated);
        writeJsonMap(PREF_ADDED_MODELS_KEY, updated);
      }
      setNewModelId('');
      setNewModelAlias('');
      setNewModelContext('128000');
      setAddModelOpen(false);
    } finally {
      setSavingNewModel(false);
    }
  };

  const handleRemoveManualModel = async (providerKey: string, modelId: string) => {
    const currentList = addedModelsMap[providerKey] ?? [];
    const nextList = currentList.filter((m) => m.id !== modelId);
    const updated = { ...addedModelsMap, [providerKey]: nextList };
    if (nextList.length === 0) delete updated[providerKey];
    setAddedModelsMap(updated);
    writeJsonMap(PREF_ADDED_MODELS_KEY, updated);

    if (selectedEntry?.custom?.ownedByCaller && selectedEntry.key === providerKey) {
      const cp = selectedEntry.custom;
      const nextIds = parseModelsJsonArray(cp.modelsJson).filter((id) => id !== modelId);
      await apiRequest(`/api/v1/models/providers/${cp.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: cp.name,
          protocolType: cp.protocolType,
          baseUrl: cp.baseUrl,
          modelsJson: JSON.stringify(nextIds),
          shareEnabled: cp.shareEnabled,
          enabled: cp.enabled,
        }),
      });
      await loadAll();
    }
  };

  const matchingSubs = useMemo(() => {
    if (!selectedEntry) return [];
    if (selectedEntry.kind === 'personal') return subscriptions;
    const keyToken = selectedEntry.key.split('-')[0].toLowerCase();
    return subscriptions.filter((s) => s.providerType.toLowerCase().includes(keyToken));
  }, [selectedEntry, subscriptions]);

  const handleTestFailover = async () => {
    if (!selectedEntry || matchingSubs.length === 0) return;
    setTestingFailover(true);
    try {
      const targetType =
        selectedEntry.kind === 'personal'
          ? matchingSubs[0]?.providerType || 'openai'
          : selectedEntry.key.split('-')[0].toLowerCase();
      const selected = await apiRequest<SubscriptionView>('/api/v1/models/subscriptions/select', {
        method: 'POST',
        body: JSON.stringify({ providerType: targetType }),
      });
      setFailoverWinnerId(selected.id);
      setStatusMessage(
        `${t('models.failoverPicked')}: ${selected.label} (${selected.planTier} · ${selected.quotaRemainingPct}%)`,
      );
    } catch (e) {
      setStatusMessage(e instanceof Error ? e.message : 'Failover selection failed');
    } finally {
      setTestingFailover(false);
    }
  };

  const handleRecharge = async (usdDollars: number) => {
    setRecharging(true);
    try {
      const nextWallet = await apiRequest<AccountWalletView>('/api/v1/billing/recharge', {
        method: 'POST',
        body: JSON.stringify({
          amountUsdMicros: Math.round(usdDollars * 1_000_000),
          note: t('models.demoTopUpNote', { amount: usdDollars.toFixed(2) }),
        }),
      });
      setWallet(nextWallet);
      window.dispatchEvent(new Event('mateone:wallet-updated'));
      const nextLedger = await apiRequest<CreditLedgerEntryView[]>('/api/v1/billing/ledger?limit=20');
      setLedger(nextLedger);
      setStatusMessage(
        t('models.rechargedStatus', {
          amount: usdDollars.toFixed(2),
          balance: (nextWallet.balanceUsdMicros / 1_000_000).toFixed(2),
        }),
      );
    } finally {
      setRecharging(false);
    }
  };

  useEffect(() => {
    const syncCli = () => setCliPrefs(readLocalCliPrefs());
    window.addEventListener(CLI_PREFS_EVENT, syncCli);
    window.addEventListener('storage', syncCli);
    return () => {
      window.removeEventListener(CLI_PREFS_EVENT, syncCli);
      window.removeEventListener('storage', syncCli);
    };
  }, []);

  const filteredCliHarnesses = useMemo(() => {
    const base = [...cliHarnesses].sort((a, b) => {
      const aReady = a.available || Boolean(cliPrefs[a.kind]?.customBinaryPath?.trim());
      const bReady = b.available || Boolean(cliPrefs[b.kind]?.customBinaryPath?.trim());
      if (aReady !== bReady) return aReady ? -1 : 1;
      return 0;
    });
    if (cliRegionFilter === 'installed') {
      return base.filter((h) => h.available || Boolean(cliPrefs[h.kind]?.customBinaryPath?.trim()));
    }
    if (cliRegionFilter === 'domestic') {
      return base.filter((h) => h.region === 'domestic');
    }
    if (cliRegionFilter === 'global') {
      return base.filter((h) => h.region !== 'domestic');
    }
    return base;
  }, [cliHarnesses, cliPrefs, cliRegionFilter]);

  const handleRescanCliPeers = async () => {
    setScanningCli(true);
    try {
      const probe = await probeLocalServices(undefined, { refresh: true });
      setCliHarnesses(probe.harnesses ?? []);
    } finally {
      setScanningCli(false);
    }
  };

  const visibleCount = useMemo(() => {
    if (!selectedEntry) return 0;
    return activeModels.filter((m) => !hiddenMap[`${selectedEntry.key}::${m.id}`]).length;
  }, [activeModels, hiddenMap, selectedEntry]);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      {/* Top Page Header for Model Providers */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('models.pageTitle')}
          </h1>
          <p className="mt-1 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('models.pageSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setConciergeOpen((v) => !v)}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium shadow-2xs"
            style={{
              backgroundColor: conciergeOpen ? 'var(--mo-bg-elevated)' : 'var(--mo-composer-bg)',
              borderColor: conciergeOpen ? 'var(--mo-accent-primary)' : 'var(--mo-composer-border)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{t('models.chatSetupBtn')}</span>
          </button>
          <button
            type="button"
            onClick={() => setShareModalOpen(true)}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium shadow-2xs"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-composer-border)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <Link2 className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
            <span>{t('models.enterShareLink')}</span>
          </button>
        </div>
      </div>

      {conciergeOpen && (
        <SetupConciergeCard
          scope="models"
          compact
          catalogProviders={catalog?.builtinProviders}
          onCompleted={() => {
            void loadAll();
          }}
        />
      )}

      {statusMessage && (
        <div
          className="flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs text-blue-500"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage(null)} className="cursor-pointer opacity-75 hover:opacity-100">
            ×
          </button>
        </div>
      )}

      {/* Two-Card Floating Layout */}
      <div className="flex min-h-[620px] flex-col gap-3.5 md:flex-row md:items-stretch">
        <ModelsLeftRail
          isZh={isZh}
          t={t}
          selectedRailKey={selectedRailKey}
          onSelectRailKey={(key) => {
            setSelectedRailKey(key);
            setMoreMenuOpen(false);
            setManageOpen(false);
            setFailoverWinnerId(null);
          }}
          cliHarnesses={cliHarnesses}
          cliPrefs={cliPrefs}
          providerSearch={providerSearch}
          onProviderSearchChange={setProviderSearch}
          filteredRailProviders={filteredRailProviders}
          filteredCatalogExtra={filteredCatalogExtra}
          showAllCatalogInRail={showAllCatalogInRail}
          onToggleShowAllCatalog={() => setShowAllCatalogInRail((v) => !v)}
          draggingKey={draggingKey}
          onSetDraggingKey={setDraggingKey}
          onReorderRail={handleReorderRail}
          onOpenAddProvider={() => {
            setEditingProvider(null);
            setAddInitialPreset(null);
            setAddModalOpen(true);
          }}
          onOpenFileImport={() => setFileImportOpen(true)}
          onOpenLocalImport={() => setLocalImportOpen(true)}
        />

        {/* Right Detail Card */}
        <section
          className="min-w-0 flex-1 overflow-y-auto rounded-2xl border"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-composer-border)',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
          }}
        >
          {selectedRailKey === '__routing__' ? (
            <SmartRoutingPane
              rustBridgeHealthy={Boolean(catalog?.rustBridgeHealthy)}
              orderedProviders={providerEntries.map((p) => ({
                id: p.key,
                name: p.title,
                brand: p.brand,
                modelCount: p.models.length,
                connected: p.connected,
              }))}
              localEndpoints={localReport?.endpoints ?? []}
              usage={usage}
              onSelectProvider={(id) => setSelectedRailKey(id)}
            />
          ) : selectedRailKey === '__cli_peers__' ? (
            <ModelsLocalCliPanel
              isZh={isZh}
              scanningCli={scanningCli}
              onRescanCliPeers={() => void handleRescanCliPeers()}
              cliRegionFilter={cliRegionFilter}
              setCliRegionFilter={setCliRegionFilter}
              cliHarnesses={cliHarnesses}
              filteredCliHarnesses={filteredCliHarnesses}
              cliPrefs={cliPrefs}
              setCliPrefs={setCliPrefs}
              copiedInstallKind={copiedInstallKind}
              setCopiedInstallKind={setCopiedInstallKind}
            />
          ) : loading && !catalog ? (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('common.loading')}
            </div>
          ) : selectedEntry ? (
            <div>
              {/* 1. Provider Detail Header + Optional Callouts + Fast Mode (no harsh divider between header & card) */}
              <div className="space-y-3.5 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                  >
                    <ProviderLogo brand={selectedEntry.brand} label={selectedEntry.title} size={22} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-base font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {selectedEntry.title}
                      </h2>
                      {selectedEntry.badgeText && (
                        <span
                          className="rounded-md px-2 py-0.5 text-[10px] font-medium"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          {selectedEntry.badgeText}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {selectedEntry.subtitle}
                    </p>
                    {selectedEntry.runtimes && Object.keys(selectedEntry.runtimes).length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {Object.keys(selectedEntry.runtimes).map((rt) => (
                          <span
                            key={rt}
                            className="rounded-md px-1.5 py-0.2 font-mono text-[10px]"
                            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                          >
                            {rt}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="relative flex flex-wrap items-center gap-2">
                  {selectedEntry.docsUrl && (
                    <a
                      href={selectedEntry.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mo-hover inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-surface)',
                        color: 'var(--mo-accent-primary)',
                      }}
                    >
                      <span>{t('models.getKeyConsole')}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {/* Active tasks count pill */}
                  {tasksForSelected.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTasksModalOpen(true)}
                      className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-surface)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      <span>{t('models.tasksInUse').replace('{count}', String(tasksForSelected.length))}</span>
                      <ChevronRight className="h-3 w-3 opacity-70" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleProbeSelected(selectedEntry)}
                    disabled={probingKey === selectedEntry.key}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                    title={t('models.probeBtn')}
                  >
                    <Radar className={`h-3 w-3 ${probingKey === selectedEntry.key ? 'animate-spin' : ''}`} />
                    <span>{t('models.probeBtn')}</span>
                  </button>

                  <span
                    className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px]"
                    style={{ color: selectedEntry.connected ? '#16a34a' : 'var(--mo-fg-muted)' }}
                  >
                    {selectedEntry.connected && <Check className="h-3 w-3" />}
                    <span>{selectedEntry.connected ? t('models.connectedStatus') : t('models.unconfiguredStatus')}</span>
                  </span>

                  {selectedEntry.builtin && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProvider(null);
                        setAddInitialPreset(selectedEntry.builtin ?? null);
                        setAddModalOpen(true);
                      }}
                      className="mo-hover h-7 cursor-pointer rounded-full border px-3 text-[11px] font-medium"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                    >
                      {t('models.configureBtn')}
                    </button>
                  )}

                  {selectedEntry.custom && selectedEntry.custom.ownedByCaller && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleToggleCustomConnected(selectedEntry)}
                        className="mo-hover h-7 cursor-pointer rounded-full border px-3 text-[11px] font-medium"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                      >
                        {selectedEntry.connected ? t('models.disconnectBtn') : t('models.reconnectBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddInitialPreset(null);
                          setEditingProvider(selectedEntry.custom ?? null);
                          setAddModalOpen(true);
                        }}
                        className="mo-hover h-7 cursor-pointer rounded-full border px-3 text-[11px] font-medium"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                      >
                        {t('models.editProvider')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMoreMenuOpen((v) => !v)}
                        className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full"
                        style={{ color: 'var(--mo-fg-muted)' }}
                        aria-label="More actions"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </>
                  )}

                  {moreMenuOpen && selectedEntry.custom && (
                    <div
                      className="mo-popover-panel absolute right-0 top-9 z-20 min-w-[148px] rounded-xl p-1"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setAddInitialPreset(null);
                          setEditingProvider(selectedEntry.custom ?? null);
                          setAddModalOpen(true);
                        }}
                        className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>{t('models.editProvider')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setMoreMenuOpen(false);
                          await apiRequest(`/api/v1/models/providers/${selectedEntry.custom!.id}`, {
                            method: 'DELETE',
                          });
                          setSelectedRailKey('openai');
                          await loadAll();
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-red-500 hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t('common.delete')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

                <ModelsProviderWalletAndCallouts
                  isZh={isZh}
                  t={t}
                  selectedEntry={selectedEntry}
                  wallet={wallet}
                  recharging={recharging}
                  onRecharge={(usd) => void handleRecharge(usd)}
                  ledger={ledger}
                  ledgerOpen={ledgerOpen}
                  setLedgerOpen={setLedgerOpen}
                  probingKey={probingKey}
                  onProbeSelected={(entry) => void handleProbeSelected(entry)}
                  fastModeMap={fastModeMap}
                  onToggleFastMode={(key, next) => {
                    const updated = { ...fastModeMap, [key]: next };
                    setFastModeMap(updated);
                    writeJsonMap(PREF_FAST_KEY, updated);
                  }}
                />
                {selectedEntry.key === 'mateone-personal' && (
                  <CloudCommercePanel isZh={isZh} onWalletChanged={() => void loadAll()} />
                )}
              </div>

              <ModelsSubscriptionAndShareSection
                t={t}
                selectedEntry={selectedEntry}
                subsExpanded={subsExpanded}
                setSubsExpanded={setSubsExpanded}
                matchingSubs={matchingSubs}
                testingFailover={testingFailover}
                failoverWinnerId={failoverWinnerId}
                onTestFailover={() => void handleTestFailover()}
                onOpenAddSubscription={() => {
                  setEditingSub(null);
                  setSubDefaultProvider(
                    selectedEntry.kind === 'personal' ? 'openai' : selectedEntry.key.split('-')[0],
                  );
                  setSubModalOpen(true);
                  setSubsExpanded(true);
                }}
                onEditSubscription={(s) => {
                  setEditingSub(s);
                  setSubDefaultProvider(s.providerType);
                  setSubModalOpen(true);
                }}
                onReload={loadAll}
                onOpenShareModal={() => setShareModalOpen(true)}
                onToggleShare={(entry, next) => void handleToggleShare(entry, next)}
              />

              {/* 5. Models List Section */}
              <ModelsProviderListSection
                t={t}
                locale={locale}
                selectedEntry={selectedEntry}
                visibleCount={visibleCount}
                probingKey={probingKey}
                onProbeSelected={(entry) => void handleProbeSelected(entry)}
                onOpenAddModel={() => {
                  setNewModelId('');
                  setNewModelAlias('');
                  setNewModelContext('128000');
                  setAddModelOpen(true);
                }}
                groupMode={groupMode}
                setGroupMode={setGroupMode}
                manageOpen={manageOpen}
                setManageOpen={setManageOpen}
                onBulkVisibility={handleBulkVisibility}
                kindFilter={kindFilter}
                setKindFilter={setKindFilter}
                modelSearch={modelSearch}
                setModelSearch={setModelSearch}
                groupedModels={groupedModels}
                collapsedGroups={collapsedGroups}
                setCollapsedGroups={setCollapsedGroups}
                hiddenMap={hiddenMap}
                favoriteSet={favoriteSet}
                onSelectAdvancedModel={setAdvancedModel}
                onToggleFavorite={(providerKey, modelId) => void handleToggleFavorite(providerKey, modelId)}
                onCycleEffort={handleCycleEffort}
                onToggleModelVisible={handleToggleModelVisible}
              />
            </div>
          ) : null}
        </section>
      </div>

      {/* Modals */}
      <AddProviderModal
        open={addModalOpen}
        onClose={() => {
          setAddModalOpen(false);
          setEditingProvider(null);
        }}
        presets={catalog?.builtinProviders ?? []}
        initialPreset={addInitialPreset}
        editingProvider={editingProvider}
        onSaved={async (createdId) => {
          await loadAll();
          if (createdId) setSelectedRailKey(createdId);
        }}
      />

      <ShareLinkModal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        sharedProviders={catalog?.sharedProviders ?? []}
        onSelectShared={(id) => setSelectedRailKey(id)}
      />

      <FileImportModal
        open={fileImportOpen}
        onClose={() => setFileImportOpen(false)}
        onImported={async (createdId) => {
          await loadAll();
          if (createdId) setSelectedRailKey(createdId);
        }}
      />

      <LocalAppImportModal
        open={localImportOpen}
        onClose={() => setLocalImportOpen(false)}
        onImported={async (createdId) => {
          await loadAll();
          if (createdId) setSelectedRailKey(createdId);
        }}
      />

      {selectedEntry && (
        <>
          <ProviderTasksModal
            open={tasksModalOpen}
            onClose={() => setTasksModalOpen(false)}
            providerTitle={selectedEntry.title}
            sessions={tasksForSelected}
            onOpenSession={onOpenSession}
          />

          <SubscriptionModal
            open={subModalOpen}
            onClose={() => {
              setSubModalOpen(false);
              setEditingSub(null);
            }}
            defaultProviderType={subDefaultProvider}
            editing={editingSub}
            onSaved={loadAll}
          />

          <ModelAdvancedModal
            open={Boolean(advancedModel)}
            onClose={() => setAdvancedModel(null)}
            providerKey={selectedEntry.key}
            providerTitle={selectedEntry.title}
            providerBrand={selectedEntry.brand}
            isLocal={selectedEntry.isLocal}
            model={advancedModel}
            override={advancedModel ? overridesMap[`${selectedEntry.key}::${advancedModel.id}`] : undefined}
            currentEffort={
              advancedModel
                ? (effortMap[`${selectedEntry.key}::${advancedModel.id}`] ?? advancedModel.defaultEffort)
                : undefined
            }
            isManualModel={
              advancedModel
                ? (manualIdsForSelected.has(advancedModel.id) || Boolean(selectedEntry.custom?.ownedByCaller))
                : false
            }
            onSave={(nextOverride, nextEffort) => {
              if (!advancedModel) return;
              handleSaveModelOverride(selectedEntry.key, advancedModel.id, nextOverride, nextEffort);
            }}
            onRemoveManualModel={
              advancedModel
                ? () => void handleRemoveManualModel(selectedEntry.key, advancedModel.id)
                : undefined
            }
          />

          <UiModal
            open={addModelOpen}
            onClose={() => setAddModelOpen(false)}
            size="md"
            title={t('models.addModelModalTitle')}
            subtitle={selectedEntry.title}
            footer={
              <>
                <UiButton variant="secondary" size="sm" onClick={() => setAddModelOpen(false)}>
                  {t('common.cancel')}
                </UiButton>
                <UiButton
                  variant="primary"
                  size="sm"
                  disabled={!newModelId.trim() || savingNewModel}
                  onClick={() => void handleAddManualModel()}
                >
                  {savingNewModel ? t('common.saving') : t('common.save')}
                </UiButton>
              </>
            }
          >
            <form onSubmit={(e) => void handleAddManualModel(e)} className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                  {t('models.modelIdLabel')}
                </span>
                <UiInput
                  autoFocus
                  value={newModelId}
                  onChange={(e) => setNewModelId(e.target.value)}
                  placeholder="gpt-6.3-astra / claude-opus-5-5 / deepseek-v4-flash"
                  className="font-mono"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('models.displayAliasLabel')}
                  </span>
                  <UiInput
                    value={newModelAlias}
                    onChange={(e) => setNewModelAlias(e.target.value)}
                    placeholder={t('models.optionalLocal')}
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {t('models.contextLimitCol')}
                  </span>
                  <UiInput
                    type="number"
                    min={1024}
                    step={1024}
                    value={newModelContext}
                    onChange={(e) => setNewModelContext(e.target.value)}
                  />
                </label>
              </div>
            </form>
          </UiModal>
        </>
      )}
    </div>
  );
}
