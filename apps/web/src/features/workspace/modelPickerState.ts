import type { UiSelectOption } from '../../components/ui';
import { resolveContextLimit } from './sessionTelemetry';

export type ModelRailCategory = 'all' | 'cli' | 'magpie' | 'local' | 'cloud' | 'custom';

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
