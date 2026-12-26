import { createElement } from 'react';
import type { UiSelectOption } from '../../components/ui';
import { translate } from '../../i18n';
import { getStoredToken, resolveApiUrl } from '../../lib/api';
import {
  fetchGitDiff,
  readWorkspaceFile,
  streamLocalModelChat,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { getLocalCustomProviderRuntime, shouldUseLocalWorkspaceStore } from '../../lib/localWorkspaceStore';
import type { LocalCliPeerPref } from '../models/modelPrefs';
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
import { formatModelShort } from './usageDisplay';
import {
  formatFallbackSelectionLabel,
  stripThinkingTags,
  type CustomProviderOption,
  type DiscoveredLocalModel,
  type ResolvedRoute,
  type SessionMessage,
} from './workspaceTypes';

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
  const opts: UiSelectOption[] = [
    { value: 'auto', label: t('workspace.providerAuto') },
    ...cloudModels.map(
      (cm): UiSelectOption => ({
        value: `cloud::${cm.modelId}`,
        label: formatModelShort(cm.displayName || cm.modelId, effLocale),
        description: wallet ? `$${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}` : cm.vendor,
        icon: createElement(ProviderLogo, {
          brand: cm.vendor || cm.modelId,
          label: cm.displayName || cm.modelId,
          size: 15,
        }),
        group: cloudGroup,
        railKey: 'cloud',
        railLabel: t('modelPicker.railCloud'),
        railBrand: 'mateone',
        railKind: 'provider',
      }),
    ),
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
    ...(() => {
      const visibleLocals = localModels.filter(
        (m) => !hiddenModelMap[`${m.runtime}::${m.id}`] && !hiddenModelMap[`magpie::${m.id}`],
      );
      const magpieLocals = visibleLocals.filter((m) => isMagpieModel(m));
      const freeLocals = visibleLocals.filter((m) => !isMagpieModel(m));
      const magpieSuppliers = disambiguateMagpieSuppliers(magpieLocals);

      const magpieOpts = magpieLocals.map((m): UiSelectOption => {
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
        return {
          value: buildStableLocalModelSelection(m),
          label: cleanLabel,
          sublabel: m.id !== cleanLabel ? m.id : undefined,
          description: supplierText || 'Magpie',
          badge: execTarget?.engineLabel ?? 'Magpie Bridge',
          priceTier: tier ?? undefined,
          icon: createElement(ProviderLogo, { brand: brandKey, label: cleanLabel, size: 15 }),
          group: magpieGroup,
          railKey: 'magpie',
          railLabel: 'Magpie',
          railBrand: 'magpie',
          railKind: 'provider',
          railRouteBadge: true,
        };
      });

      const freeOpts = freeLocals.map((m): UiSelectOption => {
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
        return {
          value: buildStableLocalModelSelection(m),
          label: cleanLabel,
          sublabel: m.id !== cleanLabel ? m.id : undefined,
          description: translate(effLocale, 'ws.route.localReady'),
          badge: runtimeLabel,
          priceTier: 'Free',
          icon: createElement(ProviderLogo, { brand: brandKey, label: cleanLabel, size: 15 }),
          group: freeGroup,
          railKey: `local:${m.runtime}`,
          railLabel: runtimeLabel,
          railBrand: m.runtime,
          railKind: 'provider',
        };
      });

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
          .slice(0, 12);
        if (modelIds.length === 0) {
          return [
            {
              value: `custom::${p.id}`,
              label: p.name,
              description: p.protocolType,
              icon: createElement(ProviderLogo, { brand: p.name, label: p.name, size: 15 }),
              group: customGroup,
              railKey: `custom:${p.id}`,
              railLabel: p.name,
              railBrand: p.name,
              railKind: 'provider',
            },
          ];
        }
        return modelIds.map((mid): UiSelectOption => {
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
            return {
              value: `custom::${p.id}::${mid}`,
              label: cleanLabel,
              sublabel: mid !== cleanLabel ? mid : undefined,
              description: supplierText ? `${p.name} · ${supplierText}` : p.name,
              badge: execTarget?.engineLabel ?? (p.protocolType || undefined),
              priceTier: tier ?? undefined,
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
          return {
            value: `custom::${p.id}::${mid}`,
            label: cleanLabel,
            sublabel: mid !== cleanLabel ? mid : undefined,
            description: p.name,
            badge: p.protocolType || undefined,
            icon: createElement(ProviderLogo, { brand: brandKey, label: cleanLabel, size: 15 }),
            group: customGroup,
            railKey: `custom:${p.id}`,
            railLabel: p.name,
            railBrand: p.name,
            railKind: 'provider',
          };
        });
      });
    })(),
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
): Promise<string> {
  const extraDirs = readExtraDirs(workspaceRoot);
  if (chips.length === 0 && extraDirs.length === 0) return '';
  const sections = await Promise.all(
    chips.map(async (chip) => {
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
        return `<attached-file name="${chip.label}">\n${chip.content ?? ''}\n</attached-file>`;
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
): string {
  const cleanPrior = priorMessages.filter((m) => m.contentText?.trim());
  const trimmedCurrent = currentPrompt.trim();
  const withoutDupTail =
    cleanPrior.length > 0 &&
    cleanPrior[cleanPrior.length - 1].role === 'user' &&
    cleanPrior[cleanPrior.length - 1].contentText?.trim() === trimmedCurrent
      ? cleanPrior.slice(0, -1)
      : cleanPrior;
  const recent = withoutDupTail.slice(-6);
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
  signal: AbortSignal;
  callbacks: {
    onThinking?: (delta: string) => void;
    onDelta?: (delta: string) => void;
  };
}) {
  const {
    providerId,
    providers,
    explicitModelId,
    priorMessages,
    composedPrompt,
    systemPrompt,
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
  const history = priorMessages
    .filter((m) => m.contentText?.trim())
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
