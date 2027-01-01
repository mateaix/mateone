import { createElement } from 'react';
import type { UiSelectOption } from '../../components/ui';
import { translate } from '../../i18n';
import { getStoredToken, resolveApiUrl } from '../../lib/api';
import { getConnectionConfig } from '../../lib/connection';
import type { PendingPermissionItem } from '../../lib/engineeringApi';
import type { WorkspacePermissionMode } from './permissionModes';
import {
  fetchGitDiff,
  readWorkspaceFile,
  streamLocalModelChat,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { getLocalCustomProviderRuntime, shouldUseLocalWorkspaceStore } from '../../lib/localWorkspaceStore';
import { PREF_EFFORT_KEY, readJsonMap, type LocalCliPeerPref } from '../models/modelPrefs';
import { readEffortStorageMap } from './ComposerEffortControl';
import { ProviderLogo, resolveCliBrandKey } from '../models/ProviderLogo';
import {
  parseModelsJsonArray,
  resolvePriceTier,
  type AccountWalletView,
  type ManagedCloudModelView,
} from '../models/types';
import { buildCliCompanionPrompt, stripCompanionXmlTags } from './companionExecution';
import {
  buildMultimodalChatContent,
  serializeAttachedImageTag,
  stripImageDataUrlsForCli,
} from './composerImages';
import { serializePastedTextTag } from './composerLongPaste';
import { readExtraDirs, serializeExtraDirTags } from './extraDirsStore';
import {
  extractInlineDbMentions,
  listDbConnections,
  listDbTables,
  type DbConnectionAsset,
} from '../database/dbApi';
import type { AttachedContextChip } from './composerPalette';
import {
  buildStableLocalModelSelection,
  disambiguateMagpieSuppliers,
  inferModelBrandKey,
  isMagpieModel,
  localModelIdentityKey,
  matchLocalModelSelection,
  normalizeEndpointRoot,
  parseMagpieModelDisplay,
  readPersistedProbedModels,
  resolveMagpieExecutionTarget,
} from '../models/magpieSource';
import {
  applySessionCompactionToHistory,
  getSessionCompaction,
  type SessionCompactionRecord,
} from './contextCompaction';
import { resolveContextLimit } from './sessionTelemetry';
import { formatModelShort } from './usageDisplay';
import {
  fetchActiveLocalAutomationTools,
  runOpenAiChatWithLocalMcpTools,
  ToolsUnsupportedError,
  type ToolLoopCallEvent,
  type ToolLoopResultEvent,
} from './mcpToolLoop';
import {
  formatFallbackSelectionLabel,
  stripThinkingTags,
  type CustomProviderOption,
  type DiscoveredLocalModel,
  type PersistedToolCallItem,
  type ResolvedRoute,
  type SessionMessage,
} from './workspaceTypes';
import { compareModelNames, formatBrandDisplayLabel } from './modelPickerState';

export function resolveRouteForSelectionPure(params: {
  sel: string;
  localModels: DiscoveredLocalModel[];
  providers: CustomProviderOption[];
  hiddenModelMap: Record<string, boolean>;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
}): ResolvedRoute {
  const { sel, localModels, providers, hiddenModelMap, cliHarnesses, cliPrefsMap } = params;
  if (sel === 'auto') {
    if (shouldUseLocalWorkspaceStore()) {
      const firstLocal =
        localModels.find((m) => !hiddenModelMap[`${m.runtime}::${m.id}`]) ?? localModels[0];
      if (firstLocal) {
        return {
          route: 'local',
          providerId: 'local-auto',
          modelId: firstLocal.id,
          localBaseUrl: firstLocal.baseUrl,
          localModelMeta: firstLocal,
        };
      }
      for (const p of providers) {
        if (!p.enabled) continue;
        const mids = parseModelsJsonArray(p.modelsJson ?? '').filter(
          (mid) => !hiddenModelMap[`${p.id}::${mid}`],
        );
        if (mids.length > 0) {
          return {
            route: 'custom',
            providerId: p.id,
            modelId: mids[0],
          };
        }
      }
      const readyClis = cliHarnesses.filter(
        (h) =>
          (h.available || Boolean(cliPrefsMap[h.kind]?.customBinaryPath?.trim())) &&
          cliPrefsMap[h.kind]?.enabled !== false,
      );
      const preferredCli = readyClis.find((h) => h.loggedIn) ?? readyClis[0];
      if (preferredCli) {
        return {
          route: 'cli',
          cliHarnessKind: preferredCli.kind,
        };
      }
    }
    return { route: 'auto' };
  }
  if (sel === 'none') {
    return { route: 'none', providerId: 'none' };
  }
  if (sel.startsWith('cloud::')) {
    return {
      route: 'cloud',
      providerId: 'mateone-cloud',
      modelId: sel.slice('cloud::'.length),
    };
  }
  if (sel.startsWith('cli::')) {
    return {
      route: 'cli',
      cliHarnessKind: sel.slice('cli::'.length),
    };
  }
  if (sel.startsWith('local::')) {
    const rest = sel.slice('local::'.length);
    const parts = rest.split('::');
    const persisted = Object.values(readPersistedProbedModels()).flat();
    const matched =
      matchLocalModelSelection(localModels, sel) ?? matchLocalModelSelection(persisted, sel);
    const inferredRuntime = parts[0]?.toLowerCase() ?? '';
    const defaultLocalBase =
      inferredRuntime === 'magpie'
        ? 'http://127.0.0.1:3425'
        : inferredRuntime === 'ollama'
          ? 'http://127.0.0.1:11434'
          : inferredRuntime === 'lm-studio'
            ? 'http://127.0.0.1:1234'
            : inferredRuntime === 'llama-cpp'
              ? 'http://127.0.0.1:8088'
              : undefined;
    return {
      route: 'local',
      providerId: 'local-auto',
      modelId: matched?.id ?? parts.slice(-1)[0] ?? rest,
      localBaseUrl: matched?.baseUrl ?? defaultLocalBase,
      localModelMeta: matched,
    };
  }
  if (sel.startsWith('custom::')) {
    const rest = sel.slice('custom::'.length);
    const sep = rest.indexOf('::');
    const providerId = sep >= 0 ? rest.slice(0, sep) : rest;
    const modelId = sep >= 0 ? rest.slice(sep + 2) : undefined;
    const probedForProvider = readPersistedProbedModels()[providerId] ?? [];
    const matchedMeta = modelId
      ? probedForProvider.find((m) => m.id === modelId) ??
        localModels.find((m) => m.id === modelId && normalizeEndpointRoot(m.baseUrl) === normalizeEndpointRoot(providers.find((p) => p.id === providerId)?.baseUrl))
      : undefined;
    const provBaseUrl = providers.find((p) => p.id === providerId)?.baseUrl;
    return {
      route: 'custom',
      providerId,
      modelId,
      localBaseUrl: matchedMeta?.baseUrl ?? provBaseUrl,
      localModelMeta: matchedMeta,
    };
  }
  return { route: 'auto' };
}

export function buildModelSourceOptions(params: {
  t: (key: string) => string;
  locale?: string;
  isZh?: boolean;
  cloudModels: ManagedCloudModelView[];
  wallet: AccountWalletView | null;
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  hiddenModelMap: Record<string, boolean>;
  providers: CustomProviderOption[];
  currentSelection?: string;
  cachedSelectionLabel?: string | null;
}): UiSelectOption[] {
  const {
    t,
    locale,
    isZh,
    cloudModels,
    wallet,
    cliHarnesses,
    cliPrefsMap,
    localModels,
    hiddenModelMap,
    providers,
    currentSelection,
    cachedSelectionLabel,
  } = params;

  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');
  const cloudSuffix = wallet
    ? `$${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}`
    : translate(effLocale, 'ws.route.payAsYouGo');
  const cloudGroup = translate(effLocale, 'ws.route.cloudGroup', { suffix: cloudSuffix });
  const cliGroup = translate(effLocale, 'ws.route.localCliGroup');
  const magpieGroup = translate(effLocale, 'ws.route.magpieGroup');
  const freeGroup = translate(effLocale, 'ws.route.localFreeGroup');
  const customGroup = translate(effLocale, 'ws.route.customProvidersGroup');
  const selectedGroup = translate(effLocale, 'ws.route.selectedModelGroup');
  const effortStorage = readEffortStorageMap();
  const modelEffortMap = readJsonMap<Record<string, string>>(PREF_EFFORT_KEY, {});
  const isZhLocale = effLocale.toLowerCase().startsWith('zh');
  const formatEffortBadge = (raw?: string | null): string | undefined => {
    const v = (raw || '').trim().toLowerCase();
    if (!v || v === 'auto') return undefined;
    if (v === 'low' || v === 'minimal') return isZhLocale ? '低' : 'Low';
    if (v === 'medium') return isZhLocale ? '中' : 'Med';
    if (v === 'high') return isZhLocale ? '高' : 'High';
    if (v === 'xhigh' || v === 'max') return isZhLocale ? '极高' : 'Max';
    return undefined;
  };
  const resolveEffortLabel = (
    selectionVal: string,
    prefKey: string | undefined,
    supportsThinking?: boolean,
  ): string | undefined => {
    const fromComposer = effortStorage[selectionVal];
    if (fromComposer && fromComposer !== 'auto') return formatEffortBadge(fromComposer);
    if (prefKey && modelEffortMap[prefKey]) return formatEffortBadge(modelEffortMap[prefKey]);
    if (supportsThinking) return formatEffortBadge('high');
    return undefined;
  };
  const cloudQuotaPct = wallet
    ? wallet.monthlyGrantUsdMicros > 0
      ? Math.min(100, Math.max(0, Math.round((wallet.balanceUsdMicros / wallet.monthlyGrantUsdMicros) * 100)))
      : wallet.balanceUsdMicros > 0
        ? 100
        : 0
    : undefined;
  const cloudSourceSummary = wallet
    ? `${(wallet.planTier || 'starter').toUpperCase()} · $${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}`
    : undefined;

  const opts: UiSelectOption[] = [
    ...cloudModels
      .filter(
        (cm) =>
          cm.enabled !== false &&
          cm.configured === true &&
          !hiddenModelMap[`mateone-personal::${cm.modelId}`] &&
          !hiddenModelMap[`cloud::${cm.modelId}`],
      )
      .map((cm): UiSelectOption => {
        const cleanLabel = formatModelShort(cm.displayName || cm.modelId, effLocale);
        const brandKey = inferModelBrandKey(cm.modelId, cleanLabel, cm.vendor, 'cloud');
        const bps = typeof cm.priceMultiplierBps === 'number' && cm.priceMultiplierBps >= 0
          ? cm.priceMultiplierBps
          : 10_000;
        const discountPct = bps < 10_000 ? Math.round((10_000 - bps) / 100) : undefined;
        const effInCost = (cm.inputCostPerMtokMicros / 1_000_000) * (bps / 10_000);
        const effOutCost = (cm.outputCostPerMtokMicros / 1_000_000) * (bps / 10_000);
        const tier = resolvePriceTier(effInCost, effOutCost, false);
        const selVal = `cloud::${cm.modelId}`;
        return {
          value: selVal,
          label: cleanLabel,
          sublabel: cm.modelId !== cleanLabel ? cm.modelId : undefined,
          description: t('modelPicker.railCloud'),
          priceTier: tier ?? undefined,
          discountPct,
          contextWindow: cm.contextWindow,
          inputCostPerMtok: effInCost,
          outputCostPerMtok: effOutCost,
          supportsThinking: cm.supportsThinking,
          supportsVision: cm.supportsVision,
          supportedEfforts: cm.supportsThinking ? ['low', 'medium', 'high'] : undefined,
          sourceSummary: cloudSourceSummary,
          engineBadge: 'cloud',
          effortLabel: resolveEffortLabel(selVal, `mateone-personal::${cm.modelId}`, cm.supportsThinking),
          railQuotaPct: cloudQuotaPct,
          brandKey,
          brandLabel: formatBrandDisplayLabel(brandKey),
          icon: createElement(ProviderLogo, {
            brand: brandKey,
            label: cleanLabel,
            size: 15,
          }),
          group: cloudGroup,
          railKey: 'cloud',
          railLabel: t('modelPicker.railCloud'),
          railBrand: 'mateone',
          railKind: 'provider',
        };
      })
      .sort(compareModelNames),
    ...(() => {
      const visibleLocals = localModels.filter(
        (m) => !hiddenModelMap[`${m.runtime}::${m.id}`] && !hiddenModelMap[`magpie::${m.id}`],
      );
      const magpieLocals = visibleLocals.filter((m) => isMagpieModel(m));
      const freeLocals = visibleLocals.filter((m) => !isMagpieModel(m));
      const magpieSuppliers = disambiguateMagpieSuppliers(magpieLocals);

      const magpieOpts = magpieLocals
        .map((m): UiSelectOption => {
          const parsed = parseMagpieModelDisplay(m);
          const rawClean = parsed.cleanName || m.displayName || m.id;
          const cleanLabel = formatModelShort(rawClean, effLocale);
          const supplierText = magpieSuppliers.get(localModelIdentityKey(m)) || parsed.supplierLabel;
          const execTarget = resolveMagpieExecutionTarget(m, cliHarnesses, cliPrefsMap);
          const tier = resolvePriceTier(
            m.inputCostPerMtok ?? undefined,
            m.outputCostPerMtok ?? undefined,
            false,
          );
          const brandKey = inferModelBrandKey(m.id, rawClean, m.ownedBy, 'magpie');
          const selVal = buildStableLocalModelSelection(m);
          return {
            value: selVal,
            label: cleanLabel,
            sublabel: m.id !== cleanLabel ? m.id : undefined,
            description: supplierText || 'Magpie',
            priceTier: tier ?? undefined,
            contextWindow: m.contextWindow ?? undefined,
            inputCostPerMtok: m.inputCostPerMtok ?? undefined,
            outputCostPerMtok: m.outputCostPerMtok ?? undefined,
            supportedEfforts: m.supportedEfforts ?? undefined,
            engineBadge: execTarget?.mode === 'cli' ? 'cli' : 'magpie',
            effortLabel: resolveEffortLabel(selVal, `${m.runtime}::${m.id}`, Boolean(m.supportedEfforts?.length)),
            brandKey,
            brandLabel: formatBrandDisplayLabel(brandKey),
            icon: createElement(ProviderLogo, { brand: brandKey, label: cleanLabel, size: 15 }),
            group: magpieGroup,
            railKey: 'magpie',
            railLabel: 'Magpie',
            railBrand: 'magpie',
            railKind: 'provider',
            railRouteBadge: true,
          };
        })
        .sort(compareModelNames);

      const freeOpts = freeLocals
        .map((m): UiSelectOption => {
          const cleanLabel = formatModelShort(m.displayName || m.id, effLocale);
          const runtimeLabel =
            m.runtime === 'ollama'
              ? 'Ollama'
              : m.runtime === 'lm-studio'
                ? 'LM Studio'
                : m.runtime === 'llama-cpp'
                  ? 'llama.cpp'
                  : m.runtime;
          const brandKey = inferModelBrandKey(m.id, m.displayName, m.ownedBy, m.runtime);
          const selVal = buildStableLocalModelSelection(m);
          return {
            value: selVal,
            label: cleanLabel,
            sublabel: m.id !== cleanLabel ? m.id : undefined,
            description: translate(effLocale, 'ws.route.localReady'),
            priceTier: 'Free',
            contextWindow: m.contextWindow ?? undefined,
            inputCostPerMtok: 0,
            outputCostPerMtok: 0,
            supportedEfforts: m.supportedEfforts ?? undefined,
            engineBadge: 'local',
            effortLabel: resolveEffortLabel(selVal, `${m.runtime}::${m.id}`, Boolean(m.supportedEfforts?.length)),
            brandKey,
            brandLabel: formatBrandDisplayLabel(brandKey),
            icon: createElement(ProviderLogo, { brand: brandKey, label: cleanLabel, size: 15 }),
            group: freeGroup,
            railKey: `local:${m.runtime}`,
            railLabel: runtimeLabel,
            railBrand: m.runtime,
            railKind: 'provider',
          };
        })
        .sort(compareModelNames);

      return [...magpieOpts, ...freeOpts];
    })(),
    ...(() => {
      const liveMagpieRoots = new Set(
        localModels
          .filter((m) => isMagpieModel(m))
          .map((m) => normalizeEndpointRoot(m.baseUrl))
          .filter(Boolean),
      );
      const persistedProbed = readPersistedProbedModels();
      return providers.flatMap((p): UiSelectOption[] => {
        const provRoot = normalizeEndpointRoot(p.baseUrl);
        if (provRoot && liveMagpieRoots.has(provRoot)) {
          return [];
        }
        const probedList = persistedProbed[p.id] ?? [];
        const probedMap = new Map(probedList.map((m) => [m.id, m]));
        const supplierMap = disambiguateMagpieSuppliers(probedList);
        const modelIds = parseModelsJsonArray(p.modelsJson ?? '')
          .filter((mid) => !hiddenModelMap[`${p.id}::${mid}`])
          .slice(0, 24);
        if (modelIds.length === 0) {
          return [
            {
              value: `custom::${p.id}`,
              label: p.name,
              description: p.protocolType,
              brandKey: inferModelBrandKey(p.name, p.name, p.name, p.name),
              brandLabel: p.name,
              icon: createElement(ProviderLogo, { brand: p.name, label: p.name, size: 15 }),
              group: customGroup,
              railKey: `custom:${p.id}`,
              railLabel: p.name,
              railBrand: p.name,
              railKind: 'provider',
            },
          ];
        }
        return modelIds
          .map((mid): UiSelectOption => {
            const dm = probedMap.get(mid);
            if (dm) {
              const parsed = parseMagpieModelDisplay(dm);
              const rawClean = parsed.cleanName || dm.displayName || mid;
              const cleanLabel = formatModelShort(rawClean, effLocale);
              const supplierText = supplierMap.get(localModelIdentityKey(dm)) || parsed.supplierLabel;
              const execTarget = resolveMagpieExecutionTarget(dm, cliHarnesses, cliPrefsMap);
              const tier = resolvePriceTier(
                dm.inputCostPerMtok ?? undefined,
                dm.outputCostPerMtok ?? undefined,
                false,
              );
              const brandKey = inferModelBrandKey(mid, rawClean, dm.ownedBy, p.name);
              const selVal = `custom::${p.id}::${mid}`;
              return {
                value: selVal,
                label: cleanLabel,
                sublabel: mid !== cleanLabel ? mid : undefined,
                description: supplierText ? `${p.name} · ${supplierText}` : p.name,
                priceTier: tier ?? undefined,
                engineBadge: execTarget?.mode === 'cli' ? 'cli' : 'custom',
                effortLabel: resolveEffortLabel(selVal, `${p.id}::${mid}`, Boolean(dm.supportedEfforts?.length)),
                brandKey,
                brandLabel: formatBrandDisplayLabel(brandKey),
                icon: createElement(ProviderLogo, { brand: brandKey, label: cleanLabel, size: 15 }),
                group: customGroup,
                railKey: `custom:${p.id}`,
                railLabel: p.name,
                railBrand: p.name,
                railKind: 'provider',
              };
            }
            const cleanLabel = formatModelShort(mid, effLocale);
            const brandKey = inferModelBrandKey(mid, cleanLabel, p.name, p.name);
            const selVal = `custom::${p.id}::${mid}`;
            return {
              value: selVal,
              label: cleanLabel,
              sublabel: mid !== cleanLabel ? mid : undefined,
              description: p.name,
              engineBadge: 'custom',
              effortLabel: resolveEffortLabel(selVal, `${p.id}::${mid}`, false),
              brandKey,
              brandLabel: formatBrandDisplayLabel(brandKey),
              icon: createElement(ProviderLogo, { brand: brandKey, label: cleanLabel, size: 15 }),
              group: customGroup,
              railKey: `custom:${p.id}`,
              railLabel: p.name,
              railBrand: p.name,
              railKind: 'provider',
            };
          })
          .sort(compareModelNames);
      });
    })(),
    ...cliHarnesses
      .filter((h) => {
        const pref = cliPrefsMap[h.kind];
        const isReady = h.available || Boolean(pref?.customBinaryPath?.trim());
        return isReady && pref?.enabled !== false;
      })
      .sort((a, b) => {
        const rank = (h: LocalCliHarnessInfo) => {
          const pref = cliPrefsMap[h.kind];
          if (h.loggedIn) return 0;
          if (pref?.credentialMode !== 'native' && h.capabilities?.customBaseUrl !== false) return 1;
          return 2;
        };
        return rank(a) - rank(b);
      })
      .map((h): UiSelectOption => {
        const pref = cliPrefsMap[h.kind];
        const regionTag =
          h.region === 'domestic' ? translate(effLocale, 'ws.route.regionCn') : '';
        const canAutoBridge =
          pref?.credentialMode !== 'native' && h.capabilities?.customBaseUrl !== false;
        const statusPart = h.loggedIn
          ? translate(effLocale, 'ws.route.signedIn')
          : canAutoBridge
            ? translate(effLocale, 'ws.route.autoBridge')
            : translate(effLocale, 'ws.route.loginRequired');
        const activeModel = pref?.defaultModel || h.detectedModel || '';
        const modelPart = activeModel ? `${formatModelShort(activeModel, effLocale)} · ` : '';
        const cliBrand = resolveCliBrandKey(h.kind, h.brandKey);
        const cliLabel = h.displayName || formatModelShort(h.kind, effLocale);
        return {
          value: `cli::${h.kind}`,
          label: cliLabel,
          description: [regionTag, `${modelPart}${statusPart}`].filter(Boolean).join(' · '),
          engineBadge: 'cli',
          icon: createElement(ProviderLogo, {
            brand: cliBrand,
            label: cliLabel,
            size: 15,
          }),
          group: cliGroup,
          railKey: `cli:${h.kind}`,
          railLabel: cliLabel,
          railBrand: cliBrand,
          railKind: 'cli',
        };
      }),
    { value: 'auto', label: t('workspace.providerAuto') },
    { value: 'none', label: t('workspace.providerFallback') },
  ];

  if (
    currentSelection &&
    currentSelection !== 'auto' &&
    currentSelection !== 'none' &&
    !opts.some((o) => o.value === currentSelection)
  ) {
    const hasCatalogEntries = opts.length > 2;
    opts.splice(1, 0, {
      value: currentSelection,
      label: cachedSelectionLabel || formatFallbackSelectionLabel(currentSelection),
      badge: hasCatalogEntries ? translate(effLocale, 'ws.route.modelUnavailableBadge') : undefined,
      description: hasCatalogEntries ? translate(effLocale, 'ws.route.modelUnavailableHint') : undefined,
      group: selectedGroup,
    });
  }

  return opts;
}

export function reconcileLocalModelSelectionPure(
  selection: string,
  hasLocalModels: boolean,
  options: UiSelectOption[],
  localeOrIsZh: string | boolean,
): string | null {
  if (!selection.startsWith('local::') || !hasLocalModels) return null;
  const parts = selection.split('::');
  const targetModelId =
    parts.length >= 4 ? parts.slice(3).join('::') : parts.slice(2).join('::');
  if (!targetModelId) return null;
  const effLocale =
    typeof localeOrIsZh === 'string' ? localeOrIsZh : localeOrIsZh ? 'zh-CN' : 'en';
  const placeholderGroup = translate(effLocale, 'ws.route.selectedModelGroup');
  if (options.some((o) => o.value === selection && o.group !== placeholderGroup)) {
    return null;
  }
  const match = options.find(
    (o) => o.value.startsWith('local::') && o.value.endsWith(`::${targetModelId}`),
  );
  return match?.value ?? null;
}

export async function resolveAttachedContextPure(
  workspaceRoot: string,
  chips: AttachedContextChip[],
  promptText?: string,
): Promise<string> {
  const extraDirs = readExtraDirs(workspaceRoot);
  const inlineDbRefs = promptText ? extractInlineDbMentions(promptText) : [];
  const dbChips = chips.filter((c) => c.type === 'db');
  const hasDbWork = dbChips.length > 0 || inlineDbRefs.length > 0;
  if (chips.length === 0 && extraDirs.length === 0 && !hasDbWork) return '';
  let cachedDbConns: DbConnectionAsset[] | null = null;
  const loadDbConns = async (): Promise<DbConnectionAsset[]> => {
    if (cachedDbConns) return cachedDbConns;
    try {
      const ctrl = new AbortController();
      const timer = globalThis.setTimeout(() => ctrl.abort(), 2500);
      try {
        cachedDbConns = await listDbConnections(ctrl.signal);
      } finally {
        globalThis.clearTimeout(timer);
      }
    } catch {
      cachedDbConns = [];
    }
    return cachedDbConns;
  };
  const resolveSingleDbContext = async (ref: string, preferredConnId?: string): Promise<string> => {
    const conns = await loadDbConns();
    const targetLower = ref.trim().toLowerCase();
    const match = conns.find(
      (c) =>
        (preferredConnId && c.id === preferredConnId) ||
        c.id.toLowerCase() === targetLower ||
        c.name.toLowerCase() === targetLower,
    );
    if (!match) {
      return `<database ref="${ref}">[not found in saved connections — call db_connections_list first]</database>`;
    }
    const headerAttrs = [
      `id="${match.id}"`,
      `name="${match.name}"`,
      `engine="${match.engine}"`,
      `environment="${match.environment}"`,
      `readOnly="${match.readOnlyLock}"`,
      match.database ? `database="${match.database}"` : '',
      match.detectedVariant ? `variant="${match.detectedVariant}"` : '',
      match.detectedVersion ? `version="${match.detectedVersion}"` : '',
    ]
      .filter(Boolean)
      .join(' ');
    let tableLines = '';
    try {
      const tables = await Promise.race([
        listDbTables(match.id),
        new Promise<never>((_, reject) =>
          globalThis.setTimeout(() => reject(new Error('timeout')), 2500),
        ),
      ]);
      const sample = tables.slice(0, 60).map((tb) => {
        const prefix = tb.schema ? `${tb.schema}.` : '';
        const rowsPart = tb.estimatedRows !== undefined ? ` (~${tb.estimatedRows} rows)` : '';
        const commentPart = tb.comment ? ` — ${tb.comment}` : '';
        return `- ${prefix}${tb.name} [${tb.tableType}]${rowsPart}${commentPart}`;
      });
      if (sample.length > 0) {
        const more = tables.length > 60 ? `\n- ... (+${tables.length - 60} more tables)` : '';
        tableLines = `\nTables (${tables.length}):\n${sample.join('\n')}${more}`;
      }
    } catch {
      tableLines = '\nTables: [unavailable right now — call db_schema_inspect if reachable]';
    }
    return `<database ${headerAttrs}>${tableLines}\nUse connectionId="${match.id}" with db_schema_inspect / db_query_readonly / db_explain / db_health_inspect.\n</database>`;
  };
  const sections = await Promise.all(
    chips.map(async (chip) => {
      if (chip.type === 'db') {
        return resolveSingleDbContext(chip.label, chip.connectionId);
      }
      if (chip.type === 'file' && chip.path) {
        try {
          const { result: res } = await readWorkspaceFile(workspaceRoot, chip.path, 16 * 1024);
          return `<file path="${res.relativePath}">\n${res.content}\n</file>`;
        } catch {
          return `<file path="${chip.path}">[unreadable]</file>`;
        }
      }
      if (chip.type === 'git-diff') {
        try {
          const { result: diff } = await fetchGitDiff(workspaceRoot, false);
          return `<git-diff root="${diff.repoRoot}">\n${diff.diffText || '(clean)'}\n</git-diff>`;
        } catch {
          return '<git-diff>[unavailable]</git-diff>';
        }
      }
      if (chip.type === 'local-file') {
        const escapedLabel = chip.label.replace(/"/g, '&quot;');
        const pathAttr = chip.path ? ` path="${chip.path.replace(/"/g, '&quot;')}"` : '';
        return `<attached-file name="${escapedLabel}"${pathAttr}>\n${chip.content ?? ''}\n</attached-file>`;
      }
      if (chip.type === 'pasted-text') {
        return serializePastedTextTag(chip);
      }
      if (chip.type === 'image') {
        return serializeAttachedImageTag(chip);
      }
      if (chip.type === 'bot') {
        return `<companion name="${chip.label}">\n${chip.content ?? ''}\n</companion>`;
      }
      if (chip.type === 'memory') {
        return `<memory title="${chip.label}">\n${chip.content ?? ''}\n</memory>`;
      }
      return '';
    }),
  );
  if (inlineDbRefs.length > 0) {
    const covered = new Set<string>();
    for (const c of dbChips) {
      covered.add(c.label.toLowerCase());
      if (c.connectionId) covered.add(c.connectionId.toLowerCase());
    }
    const extraRefs = inlineDbRefs.filter((r) => !covered.has(r.toLowerCase()));
    if (extraRefs.length > 0) {
      const dbBlocks = await Promise.all(extraRefs.map((ref) => resolveSingleDbContext(ref)));
      sections.push(...dbBlocks);
    }
  }
  if (extraDirs.length > 0) {
    sections.push(serializeExtraDirTags(extraDirs));
  }
  return sections.filter(Boolean).join('\n\n');
}

export async function streamBootEndpoint(
  targetSessionId: string,
  prompt: string,
  overrides: ResolvedRoute,
  signal: AbortSignal,
  onDelta: (d: string) => void,
  skipUserAppend = false,
  systemPrompt?: string,
): Promise<void> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const effectivePrompt = systemPrompt?.trim()
    ? buildCliCompanionPrompt(systemPrompt, stripCompanionXmlTags(prompt))
    : prompt;

  const res = await fetch(resolveApiUrl(`/api/v1/sessions/${targetSessionId}/turns/stream`), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      prompt: effectivePrompt,
      modelId: overrides.modelId,
      providerId: overrides.providerId,
      skipUserAppend,
    }),
    signal,
  });
  if (!res.ok || !res.body) {
    const errPayload = (await res.json().catch(() => null)) as { message?: string; error?: string } | null;
    throw new Error(errPayload?.message || errPayload?.error || `Stream request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let currentEvent = 'message';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

    let idx: number;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const frame = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const dataLines: string[] = [];
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) continue;
      const raw = dataLines.join('\n');
      try {
        const parsed = JSON.parse(raw) as { delta?: string; message?: string };
        if (currentEvent === 'delta' && typeof parsed.delta === 'string') {
          onDelta(parsed.delta);
        } else if (currentEvent === 'error' && parsed.message) {
          throw new Error(parsed.message);
        }
      } catch (err) {
        if (err instanceof Error && err.message && currentEvent === 'error') {
          throw err;
        }
      }
      currentEvent = 'message';
    }
  }
}

export function buildPromptWithHistoryPure(
  priorMessages: SessionMessage[],
  currentPrompt: string,
  options?: {
    compaction?: SessionCompactionRecord | null;
    contextWindowTokens?: number;
  },
): string {
  const cleanPrior = priorMessages.filter((m) => m.contentText?.trim());
  const trimmedCurrent = currentPrompt.trim();
  const withoutDupTail =
    cleanPrior.length > 0 &&
    cleanPrior[cleanPrior.length - 1].role === 'user' &&
    cleanPrior[cleanPrior.length - 1].contentText?.trim() === trimmedCurrent
      ? cleanPrior.slice(0, -1)
      : cleanPrior;
  const compacted = applySessionCompactionToHistory(
    withoutDupTail,
    options?.compaction,
    options?.contextWindowTokens,
  );
  const recent = compacted.slice(-6);
  if (recent.length === 0) return currentPrompt;
  const historyLines = recent
    .map((m) => {
      const speaker = m.role === 'assistant' ? 'Assistant' : 'User';
      const text = stripImageDataUrlsForCli(stripThinkingTags(m.contentText ?? '')).slice(0, 1200);
      return `${speaker}: ${text}`;
    })
    .join('\n');
  return `<conversation_history>\n${historyLines}\n</conversation_history>\n\n<current_request>\n${stripImageDataUrlsForCli(currentPrompt)}\n</current_request>`;
}

export async function runCustomProviderViaLocalBridgePure(params: {
  providerId: string;
  providers: CustomProviderOption[];
  explicitModelId: string | undefined;
  priorMessages: SessionMessage[];
  composedPrompt: string;
  systemPrompt?: string;
  permissionMode?: WorkspacePermissionMode;
  workspaceRoot?: string;
  userIntent?: string;
  sessionId?: string;
  onRequestToolApproval?: (
    item: PendingPermissionItem,
  ) => Promise<'allow_once' | 'allow_session' | 'reject'>;
  signal: AbortSignal;
  callbacks: {
    onThinking?: (delta: string) => void;
    onDelta?: (delta: string) => void;
    onToolCall?: (ev: ToolLoopCallEvent) => void;
    onToolResult?: (ev: ToolLoopResultEvent) => void;
  };
}): Promise<{
  content: string;
  inputTokens: number;
  outputTokens: number;
  engine: string;
  modelId: string;
  toolCalls?: PersistedToolCallItem[];
}> {
  const {
    providerId,
    providers,
    explicitModelId,
    priorMessages,
    composedPrompt,
    systemPrompt,
    permissionMode,
    workspaceRoot,
    userIntent,
    sessionId,
    onRequestToolApproval,
    signal,
    callbacks,
  } = params;
  const provMeta = providers.find((p) => p.id === providerId);
  const runtime = await getLocalCustomProviderRuntime(providerId);
  if (!runtime || !runtime.baseUrl) {
    throw new Error('Custom provider endpoint not configured in local store');
  }
  const fallbackModel = provMeta ? parseModelsJsonArray(provMeta.modelsJson ?? '')[0] : undefined;
  const targetModel = explicitModelId || fallbackModel;
  if (!targetModel) {
    throw new Error('Select a model for this custom provider');
  }
  const compactedPrior = applySessionCompactionToHistory(
    priorMessages.filter((m) => m.contentText?.trim()),
    getSessionCompaction(sessionId),
    resolveContextLimit(targetModel),
  );
  const history = compactedPrior
    .slice(-16)
    .map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: stripImageDataUrlsForCli(stripCompanionXmlTags(stripThinkingTags(m.contentText ?? ''))),
    }));
  const cleanUserContent = systemPrompt?.trim()
    ? stripCompanionXmlTags(composedPrompt) || composedPrompt
    : composedPrompt;
  const messages = [
    ...(systemPrompt?.trim() ? [{ role: 'system', content: systemPrompt.trim() }] : []),
    ...history,
    { role: 'user', content: buildMultimodalChatContent(cleanUserContent) },
  ];
  const toolBundle = await fetchActiveLocalAutomationTools(signal);
  if (toolBundle && toolBundle.tools.length > 0) {
    const cleanBase = runtime.baseUrl.trim().replace(/\/+$/, '');
    const upstreamBase = cleanBase.endsWith('/v1') ? cleanBase.slice(0, -3) : cleanBase;
    const targetProto =
      runtime.protocolType === 'anthropic'
        ? 'anthropic'
        : runtime.protocolType === 'openai-responses' || runtime.protocolType === 'responses'
          ? 'openai-responses'
          : 'openai-chat';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-mateone-upstream-url': upstreamBase,
      'x-mateone-target-protocol': targetProto,
    };
    if (runtime.apiKey?.trim()) {
      const key = runtime.apiKey.trim();
      headers.Authorization = `Bearer ${key}`;
      if (targetProto === 'anthropic') {
        headers['x-api-key'] = key;
        headers['anthropic-version'] = '2023-06-01';
      }
    }
    try {
      const loopRes = await runOpenAiChatWithLocalMcpTools({
        endpointUrl: `${getConnectionConfig().localBridgeUrl}/v1/chat/completions`,
        headers,
        model: targetModel,
        messages,
        tools: toolBundle.tools,
        systemToolAddendum: toolBundle.systemAddendum,
        permissionMode,
        workspaceRoot,
        userIntent,
        sessionId,
        onRequestToolApproval,
        engine: 'rust-llm-bridge/local',
        signal,
        onThinking: callbacks.onThinking,
        onDelta: callbacks.onDelta,
        onToolCall: callbacks.onToolCall,
        onToolResult: callbacks.onToolResult,
      });
      return { ...loopRes, modelId: targetModel };
    } catch (err) {
      if (!(err instanceof ToolsUnsupportedError)) throw err;
    }
  }
  const res = await streamLocalModelChat({
    baseUrl: runtime.baseUrl,
    model: targetModel,
    messages,
    apiKey: runtime.apiKey,
    protocol: runtime.protocolType,
    signal,
    onThinking: callbacks.onThinking,
    onDelta: callbacks.onDelta,
  });
  return { ...res, modelId: targetModel };
}
