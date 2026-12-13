import type { ModelDescriptor } from './types';

export const PREF_ORDER_KEY = 'mateone.models.railOrder.v1';
export const PREF_FAST_KEY = 'mateone.models.fastMode.v1';
export const PREF_HIDDEN_KEY = 'mateone.models.hiddenModels.v1';
export const PREF_EFFORT_KEY = 'mateone.models.modelEfforts.v1';
export const PREF_REMOTE_KEY = 'mateone.models.builtinRemote.v1';
export const PREF_OVERRIDES_KEY = 'mateone.models.modelOverrides.v1';
export const PREF_ADDED_MODELS_KEY = 'mateone.models.addedModels.v1';
export const CLI_PREFS_STORAGE_KEY = 'mateone.localCliPrefs.v1';
export const MODELS_PREFS_EVENT = 'mateone:models-prefs-changed';
export const CLI_PREFS_EVENT = 'mateone:cli-prefs-updated';

export interface LocalCliPeerPref {
  enabled?: boolean;
  defaultModel?: string;
  credentialMode?: 'native' | 'bridge';
  customBinaryPath?: string;
}

export function readLocalCliPrefs(): Record<string, LocalCliPeerPref> {
  return readJsonMap<Record<string, LocalCliPeerPref>>(CLI_PREFS_STORAGE_KEY, {});
}

export function saveLocalCliPref(kind: string, patch: Partial<LocalCliPeerPref>): Record<string, LocalCliPeerPref> {
  const cur = readLocalCliPrefs();
  const next = {
    ...cur,
    [kind]: {
      ...(cur[kind] ?? {}),
      ...patch,
    },
  };
  try {
    localStorage.setItem(CLI_PREFS_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(CLI_PREFS_EVENT));
    window.dispatchEvent(new Event(MODELS_PREFS_EVENT));
  } catch {
    // ignore storage failures
  }
  return next;
}

export interface ModelPriceOverride {
  currency: 'USD' | 'CNY';
  inputPerMtok?: number;
  outputPerMtok?: number;
  cacheReadPerMtok?: number;
  cacheCreatePerMtok?: number;
}

export interface ModelOverride {
  displayName?: string;
  contextWindow?: number;
  vision?: boolean;
  thinking?: boolean;
  pricing?: ModelPriceOverride;
}

export interface ManualModelEntry {
  id: string;
  displayName?: string;
  contextWindow?: number;
}

const CNY_TO_USD_RATE = 7.2;

export function readJsonMap<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJsonMap(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
    window.dispatchEvent(new Event(MODELS_PREFS_EVENT));
  } catch {
    // ignore storage failures
  }
}

export function applyModelOverride(
  providerKey: string,
  model: ModelDescriptor,
  overridesMap: Record<string, ModelOverride>,
  effortMap: Record<string, string>,
): {
  effective: ModelDescriptor;
  override?: ModelOverride;
  currentEffort: string | null | undefined;
  hasOverride: boolean;
} {
  const composite = `${providerKey}::${model.id}`;
  const override = overridesMap[composite];
  const savedEffort = effortMap[composite];

  let inputCostPerMtok = model.inputCostPerMtok;
  let outputCostPerMtok = model.outputCostPerMtok;
  if (override?.pricing) {
    const divisor = override.pricing.currency === 'CNY' ? CNY_TO_USD_RATE : 1;
    if (typeof override.pricing.inputPerMtok === 'number') {
      inputCostPerMtok = override.pricing.inputPerMtok / divisor;
    }
    if (typeof override.pricing.outputPerMtok === 'number') {
      outputCostPerMtok = override.pricing.outputPerMtok / divisor;
    }
  }

  const effective: ModelDescriptor = {
    ...model,
    displayName: override?.displayName?.trim() || model.displayName,
    contextWindow:
      typeof override?.contextWindow === 'number' && override.contextWindow > 0
        ? override.contextWindow
        : model.contextWindow,
    vision: typeof override?.vision === 'boolean' ? override.vision : model.vision,
    thinking: typeof override?.thinking === 'boolean' ? override.thinking : model.thinking,
    inputCostPerMtok,
    outputCostPerMtok,
  };

  const hasOverride = Boolean(
    override &&
      (override.displayName ||
        override.contextWindow ||
        typeof override.vision === 'boolean' ||
        typeof override.thinking === 'boolean' ||
        override.pricing),
  );

  return {
    effective,
    override,
    currentEffort: savedEffort ?? effective.defaultEffort,
    hasOverride,
  };
}
