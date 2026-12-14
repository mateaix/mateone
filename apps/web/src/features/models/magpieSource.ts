import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import type { LocalCliPeerPref } from './modelPrefs';
import type { DiscoveredLocalModel, ModelDescriptor } from './types';

const PROBED_SNAPSHOT_KEY = 'mateone.models.probedSnapshot.v1';

export interface MagpieParsedDisplay {
  cleanName: string;
  supplierLabel: string | null;
  providerKey: string | null;
}

export function isMagpieModel(m: Partial<DiscoveredLocalModel> | undefined | null): boolean {
  if (!m) return false;
  return (
    m.runtime === 'magpie' ||
    Boolean(m.opaqueModelId || m.magpieLabel) ||
    Boolean(m.baseUrl && m.baseUrl.includes(':3425'))
  );
}

export function normalizeEndpointRoot(url: string | undefined | null): string {
  if (!url) return '';
  const clean = url.trim().replace(/\/+$/, '');
  const root = clean.endsWith('/v1') ? clean.slice(0, -3) : clean;
  return root.replace('://localhost:', '://127.0.0.1:').toLowerCase();
}

export function isLoopbackBaseUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  const low = url.trim().toLowerCase();
  return (
    low.startsWith('http://127.0.0.1') ||
    low.startsWith('http://localhost') ||
    low.startsWith('http://[::1]') ||
    low.startsWith('https://127.0.0.1') ||
    low.startsWith('https://localhost')
  );
}

export function inferModelBrandKey(
  modelId: string,
  displayName?: string | null,
  ownedBy?: string | null,
  fallback = 'magpie',
): string {
  const combined = `${modelId} ${displayName ?? ''}`.toLowerCase();
  const tail = (modelId.split('/').pop() ?? modelId).toLowerCase();
  if (tail.includes('claude') || combined.includes('anthropic')) return 'anthropic';
  if (
    tail.startsWith('gpt-') ||
    tail.includes('-gpt-') ||
    tail.includes('codex') ||
    /^o[134](?:-|$)/.test(tail) ||
    combined.includes('chatgpt') ||
    combined.includes('openai')
  ) {
    return 'openai';
  }
  if (tail.includes('gemini') || combined.includes('google') || combined.includes('nano banana')) {
    return 'google';
  }
  if (tail.includes('deepseek')) return 'deepseek';
  if (tail.includes('kimi') || combined.includes('moonshot')) return 'moonshot';
  if (tail.includes('qwen')) return 'alibaba';
  if (tail.includes('glm') || combined.includes('zhipu')) return 'zhipu';
  if (tail.includes('minimax')) return 'minimax';
  if (tail.includes('grok') || combined.includes('xai')) return 'xai';
  if (tail.includes('llama') || combined.includes('meta-llama')) return 'meta';
  if (tail.includes('mistral') || tail.includes('codestral')) return 'mistral';
  if (tail.includes('doubao')) return 'volcengine';
  if (tail.includes('mimo')) return 'xiaomimimo';
  if (ownedBy?.trim()) return ownedBy.trim().toLowerCase();
  return fallback;
}

export function localModelIdentityKey(m: Pick<DiscoveredLocalModel, 'runtime' | 'ownedBy' | 'id'>): string {
  return `${m.runtime}::${m.ownedBy ?? ''}::${m.id}`;
}

export function parseMagpieModelDisplay(m: DiscoveredLocalModel): MagpieParsedDisplay {
  const isMagpie = m.runtime === 'magpie' || Boolean(m.opaqueModelId || m.magpieLabel);
  const rawName = (m.discoveredName || m.displayName || '').trim();
  const magpieLabel = m.magpieLabel?.trim() || '';

  let cleanName = rawName || m.id;
  if (isMagpie && magpieLabel) {
    if (magpieLabel.includes(' · ')) {
      cleanName = magpieLabel.split(' · ')[0].trim() || cleanName;
    } else if (magpieLabel.endsWith(' via Magpie')) {
      cleanName = magpieLabel.slice(0, -' via Magpie'.length).trim() || cleanName;
    } else if (!rawName) {
      cleanName = magpieLabel;
    }
  }

  let supplierLabel: string | null = m.supplierLabel?.trim() || null;
  if (!supplierLabel && isMagpie && magpieLabel) {
    const prefix = cleanName ? `${cleanName} · ` : '';
    if (prefix && magpieLabel.startsWith(prefix)) {
      const rest = magpieLabel.slice(prefix.length).trim();
      if (rest) supplierLabel = rest;
    } else if (magpieLabel.includes(' · ')) {
      const idx = magpieLabel.indexOf(' · ');
      const rest = magpieLabel.slice(idx + 3).trim();
      if (rest) supplierLabel = rest;
    }
  }
  if (!supplierLabel && isMagpie && m.ownedBy?.trim()) {
    supplierLabel = m.ownedBy.trim();
  }

  return {
    cleanName,
    supplierLabel,
    providerKey: m.ownedBy?.trim() || null,
  };
}

export function disambiguateMagpieSuppliers(
  models: DiscoveredLocalModel[],
): Map<string, string> {
  const labelOwners = new Map<string, Set<string>>();
  const parsedList = models.map((m) => {
    const parsed = parseMagpieModelDisplay(m);
    if (parsed.supplierLabel) {
      const owner = parsed.providerKey?.toLowerCase() ?? parsed.supplierLabel.toLowerCase();
      let set = labelOwners.get(parsed.supplierLabel);
      if (!set) {
        set = new Set<string>();
        labelOwners.set(parsed.supplierLabel, set);
      }
      set.add(owner);
    }
    return { m, parsed };
  });

  const out = new Map<string, string>();
  for (const { m, parsed } of parsedList) {
    if (!parsed.supplierLabel) continue;
    const owners = labelOwners.get(parsed.supplierLabel);
    const needsDisambig =
      Boolean(owners && owners.size > 1) &&
      Boolean(parsed.providerKey) &&
      parsed.providerKey!.toLowerCase() !== parsed.supplierLabel.toLowerCase();
    const display = needsDisambig
      ? `${parsed.supplierLabel} (${parsed.providerKey})`
      : parsed.supplierLabel;
    out.set(localModelIdentityKey(m), display);
  }
  return out;
}

export function buildStableLocalModelSelection(m: DiscoveredLocalModel): string {
  const isMagpie = m.runtime === 'magpie' || Boolean(m.opaqueModelId || m.magpieLabel);
  if (isMagpie) {
    return m.ownedBy?.trim()
      ? `local::${m.runtime}::${m.ownedBy.trim()}::${m.id}`
      : `local::${m.runtime}::${m.id}`;
  }
  return `local::${m.runtime}::${m.id}`;
}

export function matchLocalModelSelection(
  localModels: DiscoveredLocalModel[],
  selection: string,
): DiscoveredLocalModel | undefined {
  if (!selection.startsWith('local::')) return undefined;
  const rest = selection.slice('local::'.length);
  const parts = rest.split('::');

  if (/^\d+$/.test(parts[0] ?? '') && parts.length >= 2) {
    const idTail = parts.slice(1).join('::');
    const idx = Number(parts[0]);
    const atIdx = localModels[idx];
    if (atIdx && atIdx.id === idTail) return atIdx;
    return localModels.find((m) => m.id === idTail);
  }

  const runtime = parts[0];
  if (parts.length >= 3) {
    const owned = parts[1];
    const modelId = parts.slice(2).join('::');
    return (
      localModels.find(
        (m) => m.runtime === runtime && (m.ownedBy ?? '') === owned && m.id === modelId,
      ) ?? localModels.find((m) => m.runtime === runtime && m.id === modelId)
    );
  }
  if (parts.length === 2) {
    const modelId = parts[1];
    return localModels.find((m) => m.runtime === runtime && m.id === modelId);
  }
  return localModels.find((m) => m.id === rest);
}

export function toModelDescriptorFromDiscovered(
  dm: DiscoveredLocalModel,
  providerId: string,
  fallbackVendor: string,
  sourceLabel?: string,
): ModelDescriptor {
  const parsed = parseMagpieModelDisplay(dm);
  const resolvedBrand = inferModelBrandKey(
    dm.id,
    parsed.cleanName || dm.displayName,
    dm.ownedBy,
    fallbackVendor,
  );
  return {
    id: dm.id,
    displayName: parsed.cleanName || dm.displayName || dm.id,
    providerId,
    vendor: resolvedBrand.toUpperCase(),
    modality: 'chat',
    vision: dm.supportsVision ?? false,
    toolUse: dm.supportsTools ?? true,
    thinking: dm.supportsReasoning ?? true,
    effortLevels: dm.supportedEfforts?.length ? dm.supportedEfforts : ['low', 'medium', 'high'],
    defaultEffort: dm.supportedEfforts?.includes('high')
      ? 'high'
      : dm.supportedEfforts?.[0] ?? 'high',
    contextWindow: dm.contextWindow ?? 128000,
    maxOutputTokens: dm.maxOutputTokens ?? undefined,
    inputCostPerMtok: dm.inputCostPerMtok ?? undefined,
    outputCostPerMtok: dm.outputCostPerMtok ?? undefined,
    wireProtocol: dm.nativeProtocol ?? undefined,
    sourceLabel: sourceLabel ?? parsed.supplierLabel ?? undefined,
  };
}

export function readPersistedProbedModels(): Record<string, DiscoveredLocalModel[]> {
  try {
    const raw = localStorage.getItem(PROBED_SNAPSHOT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, DiscoveredLocalModel[]>)
      : {};
  } catch {
    return {};
  }
}

export function writePersistedProbedModels(
  key: string,
  models: DiscoveredLocalModel[],
  custom?: { id: string; name: string; protocolType: string; baseUrl: string; enabled: boolean; shareEnabled: boolean },
  detectedProtocol?: string,
  apiPersist?: (path: string, init: RequestInit) => Promise<unknown>,
): Record<string, DiscoveredLocalModel[]> {
  const current = readPersistedProbedModels();
  const next = { ...current, [key]: models };
  try {
    localStorage.setItem(PROBED_SNAPSHOT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  if (custom?.id && apiPersist && models.length > 0) {
    void apiPersist(`/api/v1/models/custom-providers/${custom.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        name: custom.name,
        protocolType: detectedProtocol || custom.protocolType,
        baseUrl: custom.baseUrl,
        modelsJson: JSON.stringify(models.map((m) => m.id)),
        enabled: custom.enabled,
        shareEnabled: custom.shareEnabled,
      }),
    }).catch(() => {});
  }
  return next;
}

export function readCustomLocalEndpoints(
  providers: Array<{ id?: string; name?: string; baseUrl?: string; enabled?: boolean }>,
): Array<{ runtime: string; baseUrl: string }> {
  const defaults = new Set([
    'http://127.0.0.1:3425',
    'http://localhost:3425',
    'http://127.0.0.1:11434',
    'http://localhost:11434',
    'http://127.0.0.1:1234',
    'http://localhost:1234',
    'http://127.0.0.1:8088',
    'http://localhost:8088',
  ]);
  const out: Array<{ runtime: string; baseUrl: string }> = [];
  const seen = new Set<string>();
  for (const p of providers) {
    if (p.enabled === false || !p.baseUrl) continue;
    const raw = p.baseUrl.trim().replace(/\/+$/, '');
    const clean = raw.endsWith('/v1') ? raw.slice(0, -3) : raw;
    if (!clean || defaults.has(clean) || seen.has(clean)) continue;
    const isLoopback =
      clean.startsWith('http://127.0.0.1') ||
      clean.startsWith('http://localhost') ||
      clean.startsWith('http://[::1]');
    const isMagpie =
      clean.includes(':3425') || (p.name ?? '').toLowerCase().includes('magpie');
    if (!isLoopback && !isMagpie) continue;
    seen.add(clean);
    out.push({ runtime: isMagpie ? 'magpie' : 'remote', baseUrl: clean });
  }
  return out;
}

export function computeTurnCostMicros(
  inputTokens: number,
  outputTokens: number,
  inputCostPerMtok?: number | null,
  outputCostPerMtok?: number | null,
): number | undefined {
  const inRate = inputCostPerMtok && inputCostPerMtok > 0 ? inputCostPerMtok : 0;
  const outRate = outputCostPerMtok && outputCostPerMtok > 0 ? outputCostPerMtok : 0;
  if (inRate === 0 && outRate === 0) return undefined;
  const usd = (Math.max(0, inputTokens) / 1_000_000) * inRate + (Math.max(0, outputTokens) / 1_000_000) * outRate;
  const micros = Math.round(usd * 1_000_000);
  return micros > 0 ? micros : undefined;
}

export type MagpieCliKind = 'claude-code' | 'codex' | 'kimi-code' | 'deepseek-harness';

export interface MagpieCliBridgeTarget {
  cliKind: MagpieCliKind;
  baseUrl: string;
  protocol: 'anthropic' | 'openai-responses' | 'openai-chat';
  supplier?: string;
}

export type MagpieExecutionTarget =
  | {
      mode: 'cli';
      cliKind: MagpieCliKind;
      baseUrl: string;
      protocol: 'anthropic' | 'openai-responses' | 'openai-chat';
      engineLabel: string;
      supplier?: string;
    }
  | {
      mode: 'bridge';
      baseUrl: string;
      protocol: 'openai-chat';
      engineLabel: string;
      supplier?: string;
    };

function pickPreferredMagpieCliKind(model: DiscoveredLocalModel): MagpieCliKind | null {
  const lowId = model.id.toLowerCase();
  const tail = lowId.split('/').pop() ?? lowId;
  if (model.nativeProtocol === 'anthropic' || tail.includes('claude')) {
    return 'claude-code';
  }
  if (
    model.nativeProtocol === 'openai-responses' ||
    tail.startsWith('gpt-') ||
    tail.includes('-gpt-') ||
    /^o[134](?:-|$)/.test(tail) ||
    tail.includes('codex')
  ) {
    return 'codex';
  }
  if (tail.includes('kimi') || lowId.includes('moonshot')) {
    return 'kimi-code';
  }
  if (tail.includes('deepseek')) {
    return 'deepseek-harness';
  }
  return null;
}

function cliEngineLabel(kind: MagpieCliKind): string {
  switch (kind) {
    case 'claude-code':
      return 'Claude Code';
    case 'codex':
      return 'Codex';
    case 'kimi-code':
      return 'Kimi Code';
    case 'deepseek-harness':
      return 'DeepSeek CLI';
  }
}

export function resolveMagpieExecutionTarget(
  model: DiscoveredLocalModel | undefined,
  cliHarnesses: LocalCliHarnessInfo[],
  cliPrefsMap: Record<string, LocalCliPeerPref | undefined>,
): MagpieExecutionTarget | null {
  if (!isMagpieModel(model) || !model?.baseUrl?.trim()) return null;
  const cleanBase = model.baseUrl.trim().replace(/\/+$/, '');
  const rootBase = cleanBase.endsWith('/v1') ? cleanBase.slice(0, -3) : cleanBase;
  if (!rootBase) return null;

  const parsed = parseMagpieModelDisplay(model);
  const supplier = parsed.supplierLabel ?? undefined;
  const targetKind = pickPreferredMagpieCliKind(model);

  if (targetKind) {
    const pref = cliPrefsMap[targetKind];
    const cliInfo = cliHarnesses.find((h) => h.kind === targetKind);
    const isReady =
      pref?.enabled !== false && Boolean(cliInfo?.available || pref?.customBinaryPath?.trim());
    if (isReady) {
      return {
        mode: 'cli',
        cliKind: targetKind,
        baseUrl: targetKind === 'claude-code' ? rootBase : `${rootBase}/v1`,
        protocol:
          targetKind === 'claude-code'
            ? 'anthropic'
            : targetKind === 'codex'
              ? 'openai-responses'
              : 'openai-chat',
        engineLabel: cliEngineLabel(targetKind),
        supplier,
      };
    }
  }

  return {
    mode: 'bridge',
    baseUrl: rootBase,
    protocol: 'openai-chat',
    engineLabel: 'Magpie Bridge',
    supplier,
  };
}

export function resolveMagpieCliBridgeTarget(
  model: DiscoveredLocalModel | undefined,
  cliHarnesses: LocalCliHarnessInfo[],
  cliPrefsMap: Record<string, LocalCliPeerPref | undefined>,
): MagpieCliBridgeTarget | null {
  const resolved = resolveMagpieExecutionTarget(model, cliHarnesses, cliPrefsMap);
  if (!resolved || resolved.mode !== 'cli') return null;
  return {
    cliKind: resolved.cliKind,
    baseUrl: resolved.baseUrl,
    protocol: resolved.protocol,
    supplier: resolved.supplier,
  };
}

export function shouldFallbackMagpieCliToBridge(err: unknown): boolean {
  if (err instanceof Error && err.name === 'AbortError') return false;
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  if (!msg) return true;
  if (
    /http\s*(401|402|403|429|500|502|503|504)|insufficient|quota|rate limit|bad gateway|upstream/.test(
      msg,
    )
  ) {
    return false;
  }
  return true;
}
