import type { UiSelectOption } from '../../components/ui';
import { getStoredToken, resolveApiUrl } from '../../lib/api';
import {
  fetchGitDiff,
  readWorkspaceFile,
  streamLocalModelChat,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { getLocalCustomProviderRuntime, shouldUseLocalWorkspaceStore } from '../../lib/localWorkspaceStore';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import {
  parseModelsJsonArray,
  type AccountWalletView,
  type ManagedCloudModelView,
} from '../models/types';
import { buildCliCompanionPrompt, stripCompanionXmlTags } from './companionExecution';
import type { AttachedContextChip } from './composerPalette';
import {
  buildStableLocalModelSelection,
  disambiguateMagpieSuppliers,
  localModelIdentityKey,
  matchLocalModelSelection,
  parseMagpieModelDisplay,
  readPersistedProbedModels,
  resolveMagpieCliBridgeTarget,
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
    if (sep >= 0) {
      return {
        route: 'custom',
        providerId: rest.slice(0, sep),
        modelId: rest.slice(sep + 2),
      };
    }
    return { route: 'custom', providerId: rest };
  }
  return { route: 'auto' };
}

export function buildModelSourceOptions(params: {
  t: (key: string) => string;
  isZh: boolean;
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

  const locale = isZh ? 'zh-CN' : 'en';
  const opts: UiSelectOption[] = [
    { value: 'auto', label: t('workspace.providerAuto') },
    ...cloudModels.map(
      (cm): UiSelectOption => ({
        value: `cloud::${cm.modelId}`,
        label: formatModelShort(cm.displayName || cm.modelId, locale),
        description: wallet ? `$${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}` : cm.vendor,
        group: isZh
          ? `MateOne AI 云端 (${wallet ? `$${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}` : '按量计费'})`
          : `MateOne AI Cloud (${wallet ? `$${(wallet.balanceUsdMicros / 1_000_000).toFixed(2)}` : 'Pay-as-you-go'})`,
      }),
    ),
    ...cliHarnesses
      .filter((h) => {
        const pref = cliPrefsMap[h.kind];
        const isReady = h.available || Boolean(pref?.customBinaryPath?.trim());
        return isReady && pref?.enabled !== false;
      })
      .map((h): UiSelectOption => {
        const pref = cliPrefsMap[h.kind];
        const regionTag = h.region === 'domestic' ? (isZh ? '国内' : 'CN') : '';
        const statusPart = h.loggedIn
          ? isZh
            ? '已认证'
            : 'Signed in'
          : pref?.credentialMode === 'native'
            ? isZh
              ? '未登录 · 需认证'
              : 'Login required'
            : isZh
              ? '自动 Bridge 代理'
              : 'Auto Bridge';
        const activeModel = pref?.defaultModel || h.detectedModel || '';
        const modelPart = activeModel ? `${formatModelShort(activeModel, locale)} · ` : '';
        return {
          value: `cli::${h.kind}`,
          label: h.displayName || formatModelShort(h.kind, locale),
          description: [regionTag, `${modelPart}${statusPart}`].filter(Boolean).join(' · '),
          group: isZh ? '本机 CLI 原生执行' : 'Local CLI Peers',
        };
      }),
    ...(() => {
      const visibleLocals = localModels.filter(
        (m) => !hiddenModelMap[`${m.runtime}::${m.id}`],
      );
      const magpieSuppliers = disambiguateMagpieSuppliers(visibleLocals);
      return visibleLocals.map((m): UiSelectOption => {
        const parsed = parseMagpieModelDisplay(m);
        const isMagpie = m.runtime === 'magpie' || Boolean(m.opaqueModelId || m.magpieLabel);
        const supplierText = magpieSuppliers.get(localModelIdentityKey(m));
        const cliTarget = resolveMagpieCliBridgeTarget(m, cliHarnesses, cliPrefsMap);
        const runtimeLabel =
          m.runtime === 'ollama' ? 'Ollama' : m.runtime === 'magpie' ? 'Magpie' : m.runtime;
        const descParts = [supplierText || runtimeLabel];
        if (cliTarget) {
          descParts.push(cliTarget.cliKind === 'claude-code' ? 'Claude Code' : 'Codex');
        }
        return {
          value: buildStableLocalModelSelection(m),
          label: formatModelShort(parsed.cleanName || m.displayName || m.id, locale),
          description: isMagpie
            ? descParts.join(' · ')
            : `${runtimeLabel} · ${isZh ? '本地就绪 · 免费' : 'Local Ready · Free'}`,
          group: isZh ? '本地模型直连（免费 / 路由）' : 'Local Models & Routers',
        };
      });
    })(),
    ...providers.flatMap((p): UiSelectOption[] => {
      const modelIds = parseModelsJsonArray(p.modelsJson ?? '')
        .filter((mid) => !hiddenModelMap[`${p.id}::${mid}`])
        .slice(0, 12);
      if (modelIds.length === 0) {
        return [
          {
            value: `custom::${p.id}`,
            label: p.name,
            description: p.protocolType,
            group: isZh ? '自定义供应商' : 'Custom Providers',
          },
        ];
      }
      return modelIds.map((mid) => ({
        value: `custom::${p.id}::${mid}`,
        label: formatModelShort(mid, locale),
        description: p.name,
        group: isZh ? '自定义供应商' : 'Custom Providers',
      }));
    }),
    { value: 'none', label: t('workspace.providerFallback') },
  ];

  if (
    currentSelection &&
    currentSelection !== 'auto' &&
    currentSelection !== 'none' &&
    !opts.some((o) => o.value === currentSelection)
  ) {
    opts.splice(1, 0, {
      value: currentSelection,
      label: cachedSelectionLabel || formatFallbackSelectionLabel(currentSelection),
      group: isZh ? '已选模型' : 'Selected Model',
    });
  }

  return opts;
}

export function reconcileLocalModelSelectionPure(
  selection: string,
  hasLocalModels: boolean,
  options: UiSelectOption[],
  isZh: boolean,
): string | null {
  if (!selection.startsWith('local::') || !hasLocalModels) return null;
  const parts = selection.split('::');
  const targetModelId =
    parts.length >= 4 ? parts.slice(3).join('::') : parts.slice(2).join('::');
  if (!targetModelId) return null;
  const placeholderGroup = isZh ? '已选模型' : 'Selected Model';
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
  if (chips.length === 0) return '';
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
      if (chip.type === 'bot') {
        return `<companion name="${chip.label}">\n${chip.content ?? ''}\n</companion>`;
      }
      if (chip.type === 'memory') {
        return `<memory title="${chip.label}">\n${chip.content ?? ''}\n</memory>`;
      }
      return '';
    }),
  );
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
      const text = stripThinkingTags(m.contentText ?? '').slice(0, 1200);
      return `${speaker}: ${text}`;
    })
    .join('\n');
  return `<conversation_history>\n${historyLines}\n</conversation_history>\n\n<current_request>\n${currentPrompt}\n</current_request>`;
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
      content: stripCompanionXmlTags(stripThinkingTags(m.contentText ?? '')),
    }));
  const cleanUserContent = systemPrompt?.trim()
    ? stripCompanionXmlTags(composedPrompt) || composedPrompt
    : composedPrompt;
  const messages = [
    ...(systemPrompt?.trim() ? [{ role: 'system', content: systemPrompt.trim() }] : []),
    ...history,
    { role: 'user', content: cleanUserContent },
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
