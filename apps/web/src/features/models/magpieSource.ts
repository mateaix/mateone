import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import type { LocalCliPeerPref } from './modelPrefs';
import type { DiscoveredLocalModel, ModelDescriptor } from './types';

const PROBED_SNAPSHOT_KEY = 'mateone.models.probedSnapshot.v1';

export interface MagpieParsedDisplay {
  cleanName: string;
  supplierLabel: string | null;
  providerKey: string | null;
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
  return {
    id: dm.id,
    displayName: parsed.cleanName || dm.displayName || dm.id,
    providerId,
    vendor: (dm.ownedBy || parsed.supplierLabel || fallbackVendor).toUpperCase(),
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

export interface MagpieCliBridgeTarget {
  cliKind: 'claude-code' | 'codex';
  baseUrl: string;
  protocol: 'anthropic' | 'openai-responses';
  supplier?: string;
}

export function resolveMagpieCliBridgeTarget(
  model: DiscoveredLocalModel | undefined,
  cliHarnesses: LocalCliHarnessInfo[],
  cliPrefsMap: Record<string, LocalCliPeerPref | undefined>,
): MagpieCliBridgeTarget | null {
  if (!model || (model.runtime !== 'magpie' && !model.opaqueModelId)) return null;
  const cleanBase = model.baseUrl.trim().replace(/\/+$/, '');
  const rootBase = cleanBase.endsWith('/v1') ? cleanBase.slice(0, -3) : cleanBase;
  if (!rootBase) return null;

  const parsed = parseMagpieModelDisplay(model);
  const lowId = model.id.toLowerCase();
  const tail = lowId.split('/').pop() ?? lowId;

  const targetKind: 'claude-code' | 'codex' | null =
    model.nativeProtocol === 'anthropic' || tail.startsWith('claude') || tail.includes('-claude-')
      ? 'claude-code'
      : model.nativeProtocol === 'openai-responses' ||
          tail.startsWith('gpt-') ||
          tail.includes('-gpt-') ||
          /^o[134]/.test(tail) ||
          tail.includes('codex')
        ? 'codex'
        : null;

  if (!targetKind) return null;
  const pref = cliPrefsMap[targetKind];
  if (pref?.enabled === false) return null;
  const cliInfo = cliHarnesses.find((h) => h.kind === targetKind);
  const isReady = Boolean(cliInfo?.available || pref?.customBinaryPath?.trim());
  if (!isReady) return null;

  return targetKind === 'claude-code'
    ? {
        cliKind: 'claude-code',
        baseUrl: rootBase,
        protocol: 'anthropic',
        supplier: parsed.supplierLabel ?? undefined,
      }
    : {
        cliKind: 'codex',
        baseUrl: `${rootBase}/v1`,
        protocol: 'openai-responses',
        supplier: parsed.supplierLabel ?? undefined,
      };
}
