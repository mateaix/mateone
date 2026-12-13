import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CreditCard,
  ExternalLink,
  GripVertical,
  Laptop,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  Upload,
  Wallet,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { copyTextToClipboard } from '../../lib/clipboard';
import {
  discoverLocalModelsDualPlane,
  probeLocalServices,
  probeProviderDualPlane,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { useI18n } from '../../i18n';
import { UiButton, UiInput, UiModal, UiSegmentedControl, UiSelect } from '../../components/ui';
import { SetupConciergeCard } from '../../components/SetupConciergeCard';
import { ProviderLogo } from './ProviderLogo';
import { SmartRoutingPane } from './SmartRoutingPane';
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
  saveLocalCliPref,
  writeJsonMap,
  type LocalCliPeerPref,
  type ManualModelEntry,
  type ModelOverride,
} from './modelPrefs';
import {
  CURATED_RAIL_IDS,
  effortDisplayLabel,
  formatContextWindow,
  inferVendorLabel,
  parseModelsJsonArray,
  resolvePriceTier,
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

function ToggleSwitch({
  checked,
  disabled = false,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        backgroundColor: checked ? '#2563eb' : 'var(--mo-border-default)',
      }}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

interface UnifiedProviderEntry {
  key: string;
  kind: 'personal' | 'builtin' | 'custom' | 'shared';
  title: string;
  subtitle: string;
  badgeText?: string;
  brand: string;
  protocol: string;
  baseUrl: string;
  docsUrl?: string | null;
  isLocal: boolean;
  connected: boolean;
  supportsFastMode: boolean;
  supportsSubscription: boolean;
  shareEnabled: boolean;
  models: ModelDescriptor[];
  builtin?: ProviderDescriptor;
  custom?: CustomProviderView;
  runtimes?: Record<string, string>;
}

interface InboxGroupedResponse {
  inbox?: Array<{ session: ProviderSessionSummary; inboxSection?: string }>;
  working?: Array<{ session: ProviderSessionSummary; inboxSection?: string }>;
  snoozed?: Array<{ session: ProviderSessionSummary; inboxSection?: string }>;
  archived?: Array<{ session: ProviderSessionSummary; inboxSection?: string }>;
}

function flattenSessions(res: InboxGroupedResponse): ProviderSessionSummary[] {
  const out: ProviderSessionSummary[] = [];
  const pushGroup = (
    items: Array<{ session: ProviderSessionSummary; inboxSection?: string }> | undefined,
    fallbackSection: string,
  ) => {
    for (const item of items ?? []) {
      if (!item?.session) continue;
      out.push({
        id: item.session.id,
        title: item.session.title,
        harnessKind: item.session.harnessKind,
        modelId: item.session.modelId,
        status: item.session.status,
        updatedAt: item.session.updatedAt,
        inboxSection: item.inboxSection || fallbackSection,
      });
    }
  };
  pushGroup(res.working, 'working');
  pushGroup(res.inbox, 'inbox');
  pushGroup(res.snoozed, 'snoozed');
  pushGroup(res.archived, 'archived');
  return out;
}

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
  const [probedModelsByKey, setProbedModelsByKey] = useState<Record<string, DiscoveredLocalModel[]>>({});
  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [probingKey, setProbingKey] = useState<string | null>(null);

  // Rail & selection
  const [railOrder, setRailOrder] = useState<string[]>(() =>
    readJsonMap<string[]>(PREF_ORDER_KEY, [...CURATED_RAIL_IDS]),
  );
  const [selectedRailKey, setSelectedRailKey] = useState<string>('openai');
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
      const [cat, subs, usg, local, inboxRes, w, led, mcm, localProbe] = await Promise.all([
        apiRequest<ModelCatalogView>('/api/v1/models/catalog'),
        apiRequest<SubscriptionView[]>('/api/v1/models/subscriptions'),
        apiRequest<UsageSummaryView>('/api/v1/models/usage/summary'),
        discoverLocalModelsDualPlane()
          .then((r) => r.report)
          .catch(() => ({
            endpoints: [],
            models: [],
          })),
        apiRequest<InboxGroupedResponse>('/api/v1/sessions/inbox').catch(() => ({})),
        apiRequest<AccountWalletView>('/api/v1/billing/wallet').catch(() => null),
        apiRequest<CreditLedgerEntryView[]>('/api/v1/billing/ledger?limit=20').catch(() => []),
        apiRequest<ManagedCloudModelView[]>('/api/v1/billing/managed-models').catch(() => []),
        probeLocalServices().catch(() => ({ services: [], harnesses: [], desktop: null })),
      ]);
      setCatalog(cat);
      setSubscriptions(subs);
      setUsage(usg);
      setLocalReport(local);
      setActiveSessions(flattenSessions(inboxRes));
      setWallet(w);
      setLedger(led);
      setManagedModels(mcm);
      setCliHarnesses(localProbe.harnesses ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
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
      const dynamicSource = probed.length > 0 ? probed : runtimeMatches;
      const dynamicDescriptors: ModelDescriptor[] = dynamicSource.map((dm) => ({
        id: dm.id,
        displayName: dm.magpieLabel || dm.displayName || dm.id,
        providerId: pid,
        vendor: inferVendorLabel(dm.ownedBy || dm.id, pid),
        modality: 'chat',
        vision: false,
        toolUse: true,
        thinking: true,
        effortLevels: ['low', 'medium', 'high'],
        defaultEffort: 'high',
        contextWindow: dm.contextWindow ?? 128000,
        inputCostPerMtok: 0,
        outputCostPerMtok: 0,
      }));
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

    // 1. MateOne AI Cloud / Personal SaaS virtual source
    const cloudModelsFromBoot: ModelDescriptor[] = managedModels.map((m) => ({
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
      title: isZh ? 'MateOne AI · 云端' : 'MateOne AI · Cloud',
      subtitle: isZh
        ? 'Boot 托管云端模型网关 · 充值按 Token 自动扣费'
        : 'Boot-hosted SaaS model gateway · Pay-as-you-go token credits',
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
      const models: ModelDescriptor[] =
        probed.length > 0
          ? probed.map((dm) => ({
              id: dm.id,
              displayName: dm.magpieLabel || dm.displayName || dm.id,
              providerId: cp.id,
              vendor: inferVendorLabel(dm.ownedBy || dm.id, cp.name),
              modality: 'chat',
              thinking: true,
              effortLevels: ['low', 'medium', 'high'],
              defaultEffort: 'high',
              contextWindow: dm.contextWindow ?? 128000,
            }))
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
      items,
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
      const { result: res } = await probeProviderDualPlane({
        providerId: entry.custom?.id,
        baseUrl: entry.baseUrl,
        protocol: entry.protocol,
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      if (res.models && res.models.length > 0) {
        setProbedModelsByKey((prev) => ({ ...prev, [entry.key]: res.models }));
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
          note: isZh ? `演示充值 +$${usdDollars.toFixed(2)}` : `Demo top-up +$${usdDollars.toFixed(2)}`,
        }),
      });
      setWallet(nextWallet);
      window.dispatchEvent(new Event('mateone:wallet-updated'));
      const nextLedger = await apiRequest<CreditLedgerEntryView[]>('/api/v1/billing/ledger?limit=20');
      setLedger(nextLedger);
      setStatusMessage(
        isZh
          ? `已充值 $${usdDollars.toFixed(2)}，当前余额 $${(nextWallet.balanceUsdMicros / 1_000_000).toFixed(2)}`
          : `Recharged $${usdDollars.toFixed(2)}. New balance: $${(nextWallet.balanceUsdMicros / 1_000_000).toFixed(2)}`,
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
      const probe = await probeLocalServices();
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
            <span>{isZh ? '对话接入' : 'Chat Setup'}</span>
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
        {/* Left Navigation Rail Card (236px) */}
        <aside
          className="flex w-full shrink-0 flex-col overflow-hidden rounded-2xl border md:w-[236px]"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-composer-border)',
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
          }}
        >
          {/* Smart Routing & Local CLI Peers Entries */}
          <div className="space-y-1 p-2">
            <button
              type="button"
              onClick={() => setSelectedRailKey('__routing__')}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                selectedRailKey === '__routing__' ? '' : 'mo-hover'
              }`}
              style={{
                backgroundColor: selectedRailKey === '__routing__' ? 'var(--mo-bg-elevated)' : 'transparent',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                }}
              >
                <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
              </span>
              <span className="truncate">{t('models.smartRouting')}</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedRailKey('__cli_peers__')}
              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                selectedRailKey === '__cli_peers__' ? '' : 'mo-hover'
              }`}
              style={{
                backgroundColor: selectedRailKey === '__cli_peers__' ? 'var(--mo-bg-elevated)' : 'transparent',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                  }}
                >
                  <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
                </span>
                <span className="truncate">{isZh ? '本机 CLI 对端' : 'Local CLI Peers'}</span>
              </span>
              <span className="shrink-0 text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                {cliHarnesses.filter((h) => h.available || Boolean(cliPrefs[h.kind]?.customBinaryPath?.trim())).length}/
                {cliHarnesses.length || 12}
              </span>
            </button>
          </div>
          <div className="mx-3 border-b" style={{ borderColor: 'var(--mo-border-default)' }} />

          {/* Draggable Provider List + Compact Search */}
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            <div
              className="flex h-7 items-center gap-1.5 rounded-lg border px-2"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
            >
              <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
              <input
                value={providerSearch}
                onChange={(e) => setProviderSearch(e.target.value)}
                placeholder={t('models.searchProvidersPlaceholder')}
                className="w-full bg-transparent text-[11px] outline-none"
                style={{ color: 'var(--mo-fg-primary)' }}
              />
            </div>

            <div className="px-2 pb-0.5 pt-1 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('models.dragToSort')}
            </div>

            {filteredRailProviders.map((item) => {
              const selected = selectedRailKey === item.key;
              return (
                <div
                  key={item.key}
                  draggable
                  onDragStart={() => setDraggingKey(item.key)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggingKey) handleReorderRail(draggingKey, item.key);
                    setDraggingKey(null);
                  }}
                  onDragEnd={() => setDraggingKey(null)}
                  onClick={() => {
                    setSelectedRailKey(item.key);
                    setMoreMenuOpen(false);
                    setManageOpen(false);
                    setFailoverWinnerId(null);
                  }}
                  className={`group flex h-9 cursor-pointer items-center justify-between gap-1.5 rounded-xl px-2 text-xs transition-colors ${
                    selected ? '' : 'mo-hover'
                  }`}
                  style={{
                    backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'transparent',
                    color: selected ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <GripVertical
                      className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-60"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    />
                    <ProviderLogo brand={item.brand} label={item.title} size={16} />
                    <span className="truncate font-medium">{item.title}</span>
                  </span>

                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className="text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                      {item.models.length > 0
                        ? `${item.models.length} ${t('models.modelsUnit')}`
                        : item.isLocal
                          ? t('models.localTag')
                          : ''}
                    </span>
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        item.connected ? 'bg-emerald-500' : 'bg-zinc-400/70'
                      }`}
                    />
                  </span>
                </div>
              );
            })}
            {/* Expandable / Searchable More Built-in Catalog Providers (full 70 presets) */}
            {filteredCatalogExtra.length > 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowAllCatalogInRail((v) => !v)}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-[11px] font-medium"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  <span>
                    {isZh
                      ? `更多内置供应商 (${filteredCatalogExtra.length})`
                      : `More Built-in Providers (${filteredCatalogExtra.length})`}
                  </span>
                  {showAllCatalogInRail || providerSearch.trim().length > 0 ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>

                {(showAllCatalogInRail || providerSearch.trim().length > 0) && (
                  <div className="mt-1 space-y-0.5">
                    {filteredCatalogExtra.map((item) => {
                      const selected = selectedRailKey === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            setSelectedRailKey(item.key);
                            setMoreMenuOpen(false);
                            setManageOpen(false);
                            setFailoverWinnerId(null);
                          }}
                          className={`flex h-8 w-full cursor-pointer items-center justify-between gap-1.5 rounded-xl px-2 text-xs transition-colors ${
                            selected ? '' : 'mo-hover'
                          }`}
                          style={{
                            backgroundColor: selected ? 'var(--mo-bg-elevated)' : 'transparent',
                            color: selected ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                          }}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <ProviderLogo brand={item.brand} label={item.title} size={15} />
                            <span className="truncate font-medium">{item.title}</span>
                          </span>
                          <span className="shrink-0 text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                            {item.models.length > 0 ? `${item.models.length}` : item.isLocal ? t('models.localTag') : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Left Rail Bottom Stacked Action Buttons */}
          <div className="space-y-1.5 border-t p-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
            <button
              type="button"
              onClick={() => {
                setEditingProvider(null);
                setAddInitialPreset(null);
                setAddModalOpen(true);
              }}
              className="mo-hover flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border text-xs font-medium"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('models.addProviderBtn')}</span>
            </button>

            <button
              type="button"
              onClick={() => setFileImportOpen(true)}
              className="mo-hover flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border text-xs font-medium"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{t('models.importFromFile')}</span>
            </button>

            <button
              type="button"
              onClick={() => setLocalImportOpen(true)}
              className="mo-hover flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border text-xs font-medium"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Laptop className="h-3.5 w-3.5" />
              <span>{t('models.importFromLocalApp')}</span>
            </button>
          </div>
        </aside>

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
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {isZh ? '本机 CLI 引擎对端 (国内 & 全球 12 款 CLI)' : 'Local CLI Engine Peers (Domestic & Global)'}
                  </h2>
                  <p className="mt-1 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh
                      ? '支持国内 Kimi Code / Qoder / Qwen Code / CodeBuddy / iFlow / Trae 及全球 Claude Code / Codex / Gemini / Cursor / OpenCode / Pi，可配置默认模型、凭证模式与自定义二进制路径并直接接入对话。'
                      : 'Drive domestic (Kimi Code, Qoder, Qwen Code, CodeBuddy, iFlow, Trae) & global CLIs directly via Rust runtime with configurable models and custom binary paths.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={scanningCli}
                  onClick={() => void handleRescanCliPeers()}
                  className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium disabled:opacity-50"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${scanningCli ? 'animate-spin' : ''}`} />
                  <span>{isZh ? '重新扫描本机 CLI' : 'Re-scan Local CLIs'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <UiSegmentedControl
                  value={cliRegionFilter}
                  onChange={setCliRegionFilter}
                  options={[
                    { id: 'all', label: isZh ? '全部' : 'All', count: cliHarnesses.length },
                    {
                      id: 'installed',
                      label: isZh ? '已就绪' : 'Ready',
                      count: cliHarnesses.filter((h) => h.available || Boolean(cliPrefs[h.kind]?.customBinaryPath?.trim())).length,
                    },
                    {
                      id: 'domestic',
                      label: isZh ? '国内 CLI' : 'Domestic',
                      count: cliHarnesses.filter((h) => h.region === 'domestic').length,
                    },
                    {
                      id: 'global',
                      label: isZh ? '海外 CLI' : 'Global',
                      count: cliHarnesses.filter((h) => h.region !== 'domestic').length,
                    },
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                {filteredCliHarnesses.map((peer) => {
                  const caps = peer.capabilities;
                  const pref = cliPrefs[peer.kind] ?? {};
                  const hasCustomPath = Boolean(pref.customBinaryPath?.trim());
                  const isReady = peer.available || hasCustomPath;
                  const chatEnabled = isReady && pref.enabled !== false;
                  const modelList = peer.defaultModels ?? [];
                  const modelOptions = [
                    {
                      value: '',
                      label: isZh ? '自动 (CLI 默认模型)' : 'Auto (CLI Default)',
                    },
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
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
                            style={{
                              borderColor: 'var(--mo-border-default)',
                              backgroundColor: 'var(--mo-composer-bg)',
                            }}
                          >
                            <ProviderLogo
                              brand={peer.brandKey || peer.kind}
                              label={peer.displayName || peer.kind}
                              size={18}
                            />
                          </span>
                          <div className="min-w-0">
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
                                  ? isZh
                                    ? '国内'
                                    : 'Domestic'
                                  : isZh
                                    ? '海外'
                                    : 'Global'}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                  isReady
                                    ? 'bg-emerald-500/15 text-emerald-500'
                                    : 'bg-zinc-500/15 text-zinc-400'
                                }`}
                              >
                                {peer.available
                                  ? peer.version || (isZh ? '已安装' : 'Installed')
                                  : hasCustomPath
                                    ? isZh
                                      ? '自定义路径'
                                      : 'Custom Path'
                                    : isZh
                                      ? '未检测到二进制'
                                      : 'Not installed'}
                              </span>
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
                                    ? peer.authSummary || (isZh ? '已登录认证' : 'Authenticated')
                                    : isZh
                                      ? '未登录 · 需认证'
                                      : 'Login Required'}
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
                          <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                            {isZh ? '对话接入' : 'In Chat'}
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

                      {/* Configuration row: default model, credential mode, custom binary path */}
                      <div
                        className="mt-3 grid gap-2 rounded-lg border p-2.5 sm:grid-cols-3"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          backgroundColor: 'var(--mo-bg-canvas)',
                        }}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                            {isZh ? '默认模型' : 'Default Model'}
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
                            {isZh ? '凭证与路由' : 'Credential Mode'}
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
                              {
                                value: 'native',
                                label: isZh ? '原生 CLI 认证' : 'Native CLI Auth',
                              },
                              {
                                value: 'bridge',
                                label: isZh ? 'Bridge 代理转发' : 'MateOne Bridge',
                              },
                            ]}
                          />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="text-[10px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
                            {isZh ? '自定义二进制路径 (可选)' : 'Custom Binary Path'}
                          </div>
                          <UiInput
                            value={pref.customBinaryPath ?? ''}
                            onChange={(e) => {
                              setCliPrefs(
                                saveLocalCliPref(peer.kind, {
                                  customBinaryPath: e.target.value,
                                }),
                              );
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
                              {isZh ? '本地 CLI 未登录，请执行' : 'CLI login required:'}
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
                              {isZh
                                ? '（或切换上方凭证模式为 Bridge 代理转发）'
                                : '(or switch Credential Mode above to MateOne Bridge)'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const loginKey = `login:${peer.kind}`;
                              void copyTextToClipboard(peer.loginCommand ?? '');
                              setCopiedInstallKind(loginKey);
                              setTimeout(
                                () => setCopiedInstallKind((cur) => (cur === loginKey ? null : cur)),
                                1500,
                              );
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
                                ? isZh
                                  ? '已复制登录命令'
                                  : 'Copied'
                                : isZh
                                  ? '复制登录命令'
                                  : 'Copy Login'}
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
                                ? isZh
                                  ? '已复制安装命令'
                                  : 'Copied'
                                : isZh
                                  ? '复制安装命令'
                                  : 'Copy Install'}
                            </span>
                          </button>
                        </div>
                      )}

                      {caps && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {caps.streaming && (
                            <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>
                              Stream
                            </span>
                          )}
                          {caps.tools && (
                            <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>
                              Tools
                            </span>
                          )}
                          {caps.resume && (
                            <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>
                              Session Resume
                            </span>
                          )}
                          {caps.planMode && (
                            <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>
                              Plan Mode
                            </span>
                          )}
                          {caps.worktrees && (
                            <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>
                              Worktree
                            </span>
                          )}
                          {caps.customBaseUrl && (
                            <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>
                              Custom Bridge URL
                            </span>
                          )}
                          {caps.cancel && (
                            <span className="rounded-md px-2 py-0.5 text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}>
                              Kill/Cancel
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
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
                      <span>{isZh ? '获取 Key / 控制台' : 'Get Key / Console'}</span>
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

              {/* SaaS Cloud Credits Wallet Card for MateOne AI Cloud */}
              {selectedEntry.key === 'mateone-personal' && wallet && (
                <div
                  className="space-y-3 rounded-xl border px-4 py-3.5 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-xl border"
                        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
                      >
                        <Wallet className="h-4 w-4 text-emerald-500" />
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold tabular-nums" style={{ color: 'var(--mo-fg-primary)' }}>
                            ${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}
                          </span>
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium uppercase text-emerald-500">
                            {wallet.planTier}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {isZh
                            ? `已消耗 $${(wallet.totalSpentUsdMicros / 1_000_000).toFixed(4)} · 累计充值 $${(wallet.totalRechargedUsdMicros / 1_000_000).toFixed(2)}`
                            : `Spent $${(wallet.totalSpentUsdMicros / 1_000_000).toFixed(4)} · Topped up $${(wallet.totalRechargedUsdMicros / 1_000_000).toFixed(2)}`}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={recharging}
                        onClick={() => void handleRecharge(10)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-3 text-[11px] font-medium disabled:opacity-50"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                      >
                        <CreditCard className="h-3 w-3" />
                        <span>+$10.00</span>
                      </button>
                      <button
                        type="button"
                        disabled={recharging}
                        onClick={() => void handleRecharge(50)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                        style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                      >
                        <Plus className="h-3 w-3" />
                        <span>+$50.00</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLedgerOpen((v) => !v)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                      >
                        <span>{isZh ? `账单明细 (${ledger.length})` : `Ledger (${ledger.length})`}</span>
                        {ledgerOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                      </button>
                    </div>
                  </div>

                  {ledgerOpen && (
                    <div className="space-y-1 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                      {ledger.length === 0 ? (
                        <div className="py-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {isZh ? '暂无账单流水' : 'No ledger entries yet.'}
                        </div>
                      ) : (
                        ledger.slice(0, 8).map((item) => (
                          <div key={item.id} className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="truncate" style={{ color: 'var(--mo-fg-secondary)' }}>
                              {item.description || item.entryType}
                              {item.modelId ? ` (${item.modelId})` : ''}
                            </span>
                            <span
                              className={`shrink-0 font-mono tabular-nums ${
                                item.amountUsdMicros >= 0 ? 'text-emerald-500' : 'text-amber-500'
                              }`}
                            >
                              {item.amountUsdMicros >= 0 ? '+' : '-'}$
                              {(Math.abs(item.amountUsdMicros) / 1_000_000).toFixed(4)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Magpie Multi-Runtime Callout */}
              {(selectedEntry.key === 'magpie' || selectedEntry.brand === 'magpie') && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                >
                  <div>
                    <div className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      Magpie Router ({selectedEntry.baseUrl})
                    </div>
                    <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('models.magpieSetupDesc')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleProbeSelected(selectedEntry)}
                    disabled={probingKey === selectedEntry.key}
                    className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
                  >
                    <Radar className="h-3 w-3" />
                    <span>{t('models.syncMagpieBtn')}</span>
                  </button>
                </div>
              )}

              {/* 2. Allow Fast Mode Card */}
              {selectedEntry.supportsFastMode && (
                <div
                  className="flex items-center justify-between gap-4 rounded-xl border px-4 py-3"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
                >
                  <div>
                    <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {t('models.allowFastTitle')}
                    </div>
                    <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('models.allowFastDesc')}
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={Boolean(fastModeMap[selectedEntry.key])}
                    ariaLabel={t('models.allowFastTitle')}
                    onChange={(next) => {
                      const updated = { ...fastModeMap, [selectedEntry.key]: next };
                      setFastModeMap(updated);
                      writeJsonMap(PREF_FAST_KEY, updated);
                    }}
                  />
                </div>
              )}
              </div>

              {/* 3. Subscription Accounts Section */}
              <div className="border-t px-5 py-3.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSubsExpanded((v) => !v)}
                    className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  >
                    {subsExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                    <span>
                      {t('models.subscriptions')} {matchingSubs.length}
                    </span>
                  </button>

                  <div className="flex items-center gap-2">
                    {matchingSubs.length > 0 && (
                      <button
                        type="button"
                        disabled={testingFailover}
                        onClick={() => void handleTestFailover()}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium disabled:opacity-50"
                        style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                      >
                        <Zap className="h-3 w-3 text-amber-500" />
                        <span>{t('models.testFailover')}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setEditingSub(null);
                        setSubDefaultProvider(
                          selectedEntry.kind === 'personal' ? 'openai' : selectedEntry.key.split('-')[0],
                        );
                        setSubModalOpen(true);
                        setSubsExpanded(true);
                      }}
                      className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-3 text-[11px] font-medium"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                    >
                      <Plus className="h-3 w-3" />
                      <span>{t('models.addAccountBtn')}</span>
                    </button>
                  </div>
                </div>

                {subsExpanded && (
                  <div className="mt-2.5 space-y-1.5">
                    {matchingSubs.length === 0 ? (
                      <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {t('models.noSubscriptionsHint')}
                      </div>
                    ) : (
                      matchingSubs.map((s) => {
                        const pct = Math.max(0, Math.min(100, s.quotaRemainingPct ?? 100));
                        const barColor =
                          pct >= 50 ? '#16a34a' : pct >= 20 ? '#f59e0b' : '#ef4444';
                        const isWinner = failoverWinnerId === s.id;
                        const inCooldown = s.cooldownUntil > Date.now();
                        return (
                          <div
                            key={s.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                            style={{
                              backgroundColor: 'var(--mo-bg-surface)',
                              borderColor: isWinner ? '#16a34a' : 'var(--mo-border-default)',
                            }}
                          >
                            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                              <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                                {s.label}
                              </span>
                              <span
                                className="rounded px-1.5 py-0.5 text-[10px]"
                                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                              >
                                {s.planTier}
                              </span>
                              <span className="text-[10px] font-mono" style={{ color: 'var(--mo-fg-muted)' }}>
                                P{s.priority}
                              </span>
                              {inCooldown && (
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-600">
                                  Cooldown
                                </span>
                              )}
                              {isWinner && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
                                  <Check className="h-3 w-3" />
                                  {t('models.failoverWinnerBadge')}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-3">
                              <div className="flex items-center gap-2">
                                <div
                                  className="h-1.5 w-20 overflow-hidden rounded-full"
                                  style={{ backgroundColor: 'var(--mo-border-default)' }}
                                >
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{ width: `${pct}%`, backgroundColor: barColor }}
                                  />
                                </div>
                                <span className="w-16 text-right text-[11px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                                  {t('models.remainingQuota').replace('{pct}', String(pct))}
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSub(s);
                                  setSubDefaultProvider(s.providerType);
                                  setSubModalOpen(true);
                                }}
                                className="mo-hover cursor-pointer rounded p-1"
                                style={{ color: 'var(--mo-fg-muted)' }}
                                aria-label={`Edit ${s.label}`}
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiRequest(`/api/v1/models/subscriptions/${s.id}`, { method: 'DELETE' });
                                  await loadAll();
                                }}
                                className="cursor-pointer rounded p-1 text-red-500 hover:bg-red-500/10"
                                aria-label={`Remove ${s.label}`}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* 4. Allow Remote Call Section */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {t('models.allowRemoteCall')}
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('models.allowRemoteCallDesc')}
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShareModalOpen(true)}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-3 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    <span>{t('models.remoteAndShare')}</span>
                    <ChevronRight className="h-3 w-3" />
                  </button>
                  <ToggleSwitch
                    checked={selectedEntry.shareEnabled}
                    ariaLabel={t('models.allowRemoteCall')}
                    onChange={(next) => void handleToggleShare(selectedEntry, next)}
                  />
                </div>
              </div>

              {/* 5. Models List Section */}
              <div className="border-t px-5 py-4" style={{ borderColor: 'var(--mo-border-default)' }}>
                {/* Header & Manage Row */}
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {t('models.modelsHeader')}
                      </h3>
                      <span className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                        {t('models.showingCount').replace('{count}', String(visibleCount))}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('models.modelsHelperDesc')}
                    </p>
                  </div>

                  <div className="relative flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleProbeSelected(selectedEntry)}
                      className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
                      style={{ color: 'var(--mo-fg-muted)' }}
                      title={t('common.refresh')}
                      aria-label={t('common.refresh')}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${probingKey === selectedEntry.key ? 'animate-spin' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setNewModelId('');
                        setNewModelAlias('');
                        setNewModelContext('128000');
                        setAddModelOpen(true);
                      }}
                      className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium leading-none"
                      style={{
                        backgroundColor: 'var(--mo-composer-bg)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <Plus className="h-3 w-3 shrink-0" />
                      <span className="leading-none">{t('models.addModelBtn')}</span>
                    </button>

                    <UiSelect
                      variant="outline-pill"
                      align="right"
                      minMenuWidth={152}
                      ariaLabel="Group Models"
                      value={groupMode}
                      onChange={(next) => setGroupMode(next as 'vendor' | 'modality' | 'flat')}
                      options={[
                        { value: 'vendor', label: t('models.groupByVendor') },
                        { value: 'modality', label: t('models.groupByModality') },
                        { value: 'flat', label: t('models.groupFlat') },
                      ]}
                    />

                    <button
                      type="button"
                      onClick={() => setManageOpen((v) => !v)}
                      className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium leading-none"
                      style={{
                        backgroundColor: 'var(--mo-composer-bg)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-secondary)',
                      }}
                    >
                      <span className="leading-none">{t('models.manageBtn')}</span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-65" />
                    </button>

                    {manageOpen && (
                      <div className="mo-popover-panel absolute right-0 top-8 z-20 min-w-[140px] rounded-2xl p-1">
                        <button
                          type="button"
                          onClick={() => handleBulkVisibility('show')}
                          className="mo-hover block w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left text-xs"
                        >
                          {t('models.showAll')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBulkVisibility('hide')}
                          className="mo-hover block w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left text-xs"
                        >
                          {t('models.hideAll')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBulkVisibility('reset')}
                          className="mo-hover block w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left text-xs"
                        >
                          {t('models.resetDefault')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Segmented Filter + Model Search Row */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
                  <UiSegmentedControl
                    value={kindFilter}
                    onChange={(next) =>
                      setKindFilter(next as 'all' | 'chat' | 'image' | 'thinking' | 'favorites')
                    }
                    options={[
                      { id: 'all', label: t('models.filterAll') },
                      { id: 'chat', label: t('models.tabChat') },
                      { id: 'image', label: t('models.tabImage') },
                      { id: 'thinking', label: t('models.tabReasoning') },
                      { id: 'favorites', label: t('models.tabFavorites') },
                    ]}
                  />

                  <div
                    className="flex h-8 w-full items-center gap-1.5 rounded-full border px-3 sm:w-56"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                    <input
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder={t('models.searchModelsPlaceholder')}
                      className="w-full bg-transparent text-xs outline-none"
                    />
                  </div>
                </div>

                {/* Column Header Row */}
                <div
                  className="mt-3 flex items-center gap-3 border-b px-2 pb-1.5 text-[11px] font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                >
                  <span className="flex-1" />
                  <span className="hidden w-24 shrink-0 text-right sm:block">{t('models.contextLimitCol')}</span>
                  <span className="w-16 shrink-0 text-right">{t('models.reasoningEffortCol')}</span>
                  <span className="w-[66px] shrink-0" />
                </div>

                {/* Model Groups & Rows */}
                <div className="mt-2 space-y-3">
                  {groupedModels.length === 0 ? (
                    <div className="py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('models.noMatchingModels')}
                    </div>
                  ) : (
                    groupedModels.map((grp) => {
                      const collapsed = Boolean(collapsedGroups[grp.groupKey]);
                      return (
                        <div key={grp.groupKey}>
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedGroups((prev) => ({
                                ...prev,
                                [grp.groupKey]: !prev[grp.groupKey],
                              }))
                            }
                            className="flex cursor-pointer items-center gap-1.5 px-2 py-1 text-[11px] font-medium tracking-wide"
                            style={{ color: 'var(--mo-fg-muted)' }}
                          >
                            {collapsed ? (
                              <ChevronRight className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                            <span>{grp.title}</span>
                            <span className="tabular-nums">{grp.items.length}</span>
                          </button>

                          {!collapsed && (
                            <div className="mt-0.5 space-y-0.5">
                              {grp.items.map(({ raw, effective, currentEffort, hasOverride }) => {
                                const rowVisible = !hiddenMap[`${selectedEntry.key}::${raw.id}`];
                                const fav = favoriteSet.has(`${selectedEntry.key}:${raw.id}`);
                                const tier = resolvePriceTier(
                                  effective.inputCostPerMtok,
                                  effective.outputCostPerMtok,
                                  selectedEntry.isLocal,
                                );

                                return (
                                  <div
                                    key={`${selectedEntry.key}-${raw.id}`}
                                    onClick={() => setAdvancedModel(raw)}
                                    className="mo-hover group/row flex cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-xs transition-opacity"
                                    style={{ opacity: rowVisible ? 1 : 0.52 }}
                                  >
                                    <ProviderLogo
                                      brand={effective.vendor || selectedEntry.brand}
                                      label={effective.displayName || effective.id}
                                      size={17}
                                    />

                                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                      <span
                                        className="truncate font-medium"
                                        style={{ color: 'var(--mo-fg-primary)' }}
                                        title={raw.id}
                                      >
                                        {effective.displayName || raw.id}
                                      </span>

                                      {hasOverride && (
                                        <span
                                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500"
                                          title={t('models.customOverrideTag')}
                                        />
                                      )}

                                      {tier === 'free' ? (
                                        <span
                                          className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: '#16a34a' }}
                                        >
                                          Free
                                        </span>
                                      ) : tier ? (
                                        <span
                                          className="text-[11px] font-semibold tracking-tighter"
                                          style={{ color: 'var(--mo-fg-muted)' }}
                                          title={`In $${(effective.inputCostPerMtok ?? 0).toFixed(2)}/M · Out $${(effective.outputCostPerMtok ?? 0).toFixed(2)}/M`}
                                        >
                                          {tier}
                                        </span>
                                      ) : null}

                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleToggleFavorite(selectedEntry.key, raw.id);
                                        }}
                                        className="ml-1 cursor-pointer rounded p-0.5 transition-opacity hover:opacity-100"
                                        style={{ color: fav ? '#f59e0b' : 'var(--mo-fg-muted)', opacity: fav ? 1 : 0.4 }}
                                        aria-label={`Favorite ${raw.id}`}
                                      >
                                        <Star className={`h-3 w-3 ${fav ? 'fill-amber-400' : ''}`} />
                                      </button>
                                    </div>

                                    <span
                                      className="hidden w-24 shrink-0 text-right text-xs tabular-nums sm:block"
                                      style={{ color: 'var(--mo-fg-muted)' }}
                                    >
                                      {formatContextWindow(effective.contextWindow)}
                                    </span>

                                    <div className="flex w-16 shrink-0 items-center justify-end">
                                      {effective.thinking && currentEffort ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleCycleEffort(selectedEntry.key, effective);
                                          }}
                                          className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]"
                                          style={{ color: 'var(--mo-fg-muted)' }}
                                          title={t('models.cycleEffortHint')}
                                        >
                                          <span>{effortDisplayLabel(currentEffort, locale)}</span>
                                          <SlidersHorizontal className="h-3 w-3" />
                                        </button>
                                      ) : (
                                        <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                          —
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex w-[66px] shrink-0 items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setAdvancedModel(raw);
                                        }}
                                        className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-60 group-hover/row:opacity-100"
                                        style={{ color: 'var(--mo-fg-muted)' }}
                                        aria-label={`Configure ${raw.id}`}
                                        title={t('models.modelAdvancedTitle')}
                                      >
                                        <Settings2 className="h-3.5 w-3.5" />
                                      </button>

                                      <ToggleSwitch
                                        checked={rowVisible}
                                        ariaLabel={`Toggle ${effective.displayName || raw.id}`}
                                        onChange={(next) =>
                                          handleToggleModelVisible(selectedEntry.key, raw.id, next)
                                        }
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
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
                  placeholder="gpt-5.2 / claude-sonnet-4-6 / deepseek-reasoner"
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
