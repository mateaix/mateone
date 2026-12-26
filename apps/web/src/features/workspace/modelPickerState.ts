import type { UiSelectOption } from '../../components/ui';
import { resolveCliBrandKey } from '../models/ProviderLogo';
import { resolveContextLimit } from './sessionTelemetry';

export type ModelRailCategory = 'all' | 'cli' | 'magpie' | 'local' | 'cloud' | 'custom';

export interface ModelPickerRailItem {
  id: string;
  kind: 'all' | 'provider' | 'cli';
  label: string;
  brand?: string;
  count: number;
  routeBadge?: boolean;
  separatorBefore?: boolean;
}

export const MODEL_PICKER_FAVORITES_KEY = 'mateone.modelPicker.favorites.v1';
export const MODEL_PICKER_RECENT_KEY = 'mateone.modelPicker.recent.v1';
export const MODEL_PICKER_PREFS_EVENT = 'mateone:model-picker-prefs';
const MAX_RECENT_MODELS = 8;

export function isTrackableModelSelection(value: string): boolean {
  const trimmed = value.trim();
  return Boolean(trimmed) && trimmed !== 'auto' && trimmed !== 'none';
}

export function classifyModelOption(opt: UiSelectOption): ModelRailCategory {
  const val = opt.value || '';
  if (val.startsWith('cli::')) return 'cli';
  if (val.startsWith('local::magpie::')) return 'magpie';
  if (val.startsWith('local::')) return 'local';
  if (val.startsWith('cloud::')) return 'cloud';
  if (val.startsWith('custom::')) return 'custom';
  return 'all';
}

export function resolveOptionRailKey(opt: UiSelectOption): string {
  if (opt.railKey) return opt.railKey;
  const val = opt.value || '';
  if (val.startsWith('cli::')) return `cli:${val.slice('cli::'.length)}`;
  if (val.startsWith('local::magpie::')) return 'magpie';
  if (val.startsWith('local::')) {
    const rest = val.slice('local::'.length);
    const sepIdx = rest.indexOf('::');
    const runtime = sepIdx >= 0 ? rest.slice(0, sepIdx) : rest;
    return runtime ? `local:${runtime}` : 'local';
  }
  if (val.startsWith('cloud::')) return 'cloud';
  if (val.startsWith('custom::')) {
    const rest = val.slice('custom::'.length);
    const sepIdx = rest.indexOf('::');
    const providerId = sepIdx >= 0 ? rest.slice(0, sepIdx) : rest;
    return providerId ? `custom:${providerId}` : 'custom';
  }
  return 'all';
}

function formatRuntimeDisplayName(runtime: string, fallback: string): string {
  const norm = runtime.trim().toLowerCase();
  if (norm === 'ollama') return 'Ollama';
  if (norm === 'lm-studio' || norm === 'lmstudio') return 'LM Studio';
  if (norm === 'llama-cpp' || norm === 'llamacpp') return 'llama.cpp';
  if (norm === 'vllm') return 'vLLM';
  return runtime || fallback;
}

export function buildModelPickerRailItems(
  options: readonly UiSelectOption[],
  labels: {
    all: string;
    cloud: string;
    magpie: string;
    local: string;
    custom: string;
  },
): ModelPickerRailItem[] {
  const providerMap = new Map<string, ModelPickerRailItem>();
  const cliMap = new Map<string, ModelPickerRailItem>();

  for (const opt of options) {
    const key = resolveOptionRailKey(opt);
    if (key === 'all') continue;

    const inferredKind: 'provider' | 'cli' =
      opt.railKind ?? (key.startsWith('cli:') ? 'cli' : 'provider');
    const targetMap = inferredKind === 'cli' ? cliMap : providerMap;
    const existing = targetMap.get(key);
    if (existing) {
      existing.count += 1;
      continue;
    }

    let label = opt.railLabel || '';
    let brand = opt.railBrand;
    let routeBadge = opt.railRouteBadge;

    if (inferredKind === 'cli') {
      const cliKind = key.startsWith('cli:') ? key.slice('cli:'.length) : opt.value.slice('cli::'.length);
      if (!label) label = opt.label || cliKind;
      if (!brand) brand = resolveCliBrandKey(cliKind);
    } else if (key === 'magpie') {
      if (!label) label = labels.magpie || 'Magpie';
      if (!brand) brand = 'magpie';
      if (routeBadge === undefined) routeBadge = true;
    } else if (key === 'cloud') {
      if (!label) label = labels.cloud;
      if (!brand) brand = 'mateone';
    } else if (key.startsWith('local:')) {
      const runtime = key.slice('local:'.length);
      if (!label) label = formatRuntimeDisplayName(runtime, labels.local);
      if (!brand) brand = runtime;
    } else if (key.startsWith('custom:')) {
      if (!label) label = opt.description || labels.custom;
      if (!brand) brand = label;
    } else {
      if (!label) label = opt.group || labels.custom;
      if (!brand) brand = label;
    }

    targetMap.set(key, {
      id: key,
      kind: inferredKind,
      label,
      brand,
      count: 1,
      ...(routeBadge ? { routeBadge: true } : {}),
    });
  }

  const out: ModelPickerRailItem[] = [
    { id: 'all', kind: 'all', label: labels.all, count: options.length },
  ];

  const providers = Array.from(providerMap.values());
  const clis = Array.from(cliMap.values());

  providers.forEach((item, idx) => {
    out.push(idx === 0 ? { ...item, separatorBefore: true } : item);
  });
  clis.forEach((item, idx) => {
    out.push(idx === 0 ? { ...item, separatorBefore: true } : item);
  });

  return out;
}

function readStringList(storageKey: string): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      if (!isTrackableModelSelection(item) || seen.has(item)) continue;
      seen.add(item);
      out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

function writeStringList(storageKey: string, list: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(list));
  } catch {
    // ignore quota / storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MODEL_PICKER_PREFS_EVENT));
  }
}

export function readFavoriteModels(): string[] {
  return readStringList(MODEL_PICKER_FAVORITES_KEY);
}

export function toggleFavoriteModel(value: string): string[] {
  if (!isTrackableModelSelection(value)) return readFavoriteModels();
  const current = readFavoriteModels();
  const exists = current.includes(value);
  const next = exists ? current.filter((v) => v !== value) : [value, ...current];
  writeStringList(MODEL_PICKER_FAVORITES_KEY, next);
  return next;
}

export function readRecentModels(): string[] {
  return readStringList(MODEL_PICKER_RECENT_KEY);
}

export function recordRecentModel(value: string): string[] {
  if (!isTrackableModelSelection(value)) return readRecentModels();
  const current = readRecentModels();
  const next = [value, ...current.filter((v) => v !== value)].slice(0, MAX_RECENT_MODELS);
  writeStringList(MODEL_PICKER_RECENT_KEY, next);
  return next;
}

export interface ModelSwitchWindowAssessment {
  level: 'ok' | 'warn' | 'overflow';
  projectedPct: number;
  targetLimit: number;
}

export function assessModelSwitchWindow(
  currentTokens: number,
  targetSelection: string,
  targetLabel?: string,
): ModelSwitchWindowAssessment {
  const targetLimit = resolveContextLimit(`${targetSelection} ${targetLabel ?? ''}`);
  if (
    !Number.isFinite(currentTokens) ||
    currentTokens <= 0 ||
    !isTrackableModelSelection(targetSelection)
  ) {
    return { level: 'ok', projectedPct: 0, targetLimit };
  }
  const ratio = currentTokens / targetLimit;
  const projectedPct = Math.round(ratio * 100);
  if (ratio >= 1) {
    return { level: 'overflow', projectedPct, targetLimit };
  }
  if (ratio >= 0.8) {
    return { level: 'warn', projectedPct, targetLimit };
  }
  return { level: 'ok', projectedPct, targetLimit };
}
