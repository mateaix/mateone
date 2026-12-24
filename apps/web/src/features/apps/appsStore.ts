import type { ScenarioAppDef } from './appsCatalog';

export const CUSTOM_APPS_KEY = 'mateone.apps.custom.v1';
export const SAVED_APP_COMBOS_KEY = 'mateone.apps.combos.v1';
export const COMBO_COLORS_KEY = 'mateone.apps.comboColors.v1';
export const RECENT_APPS_KEY = 'mateone.apps.recent.v1';
export const APPS_UPDATED_EVENT = 'mateone:apps-updated';

const MAX_CUSTOM_APPS = 48;
const MAX_SAVED_COMBOS = 24;
const MAX_RECENT_APPS = 8;

export interface SavedAppCombo {
  id: string;
  name: string;
  appIds: string[];
  color?: string;
  createdAt: number;
  updatedAt: number;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as { localStorage?: Storage }).localStorage ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

function emitAppsUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(APPS_UPDATED_EVENT));
  }
}

function normalizeIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return Array.from(
    new Set(
      ids
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ).slice(0, 8);
}

export function readSavedAppCombos(): SavedAppCombo[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(SAVED_APP_COMBOS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SavedAppCombo => {
        if (!item || typeof item !== 'object') return false;
        const row = item as Partial<SavedAppCombo>;
        return (
          typeof row.id === 'string' &&
          typeof row.name === 'string' &&
          row.name.trim().length > 0 &&
          Array.isArray(row.appIds) &&
          row.appIds.length > 0
        );
      })
      .map((item) => ({
        id: item.id,
        name: item.name.trim(),
        appIds: normalizeIds(item.appIds),
        color: typeof item.color === 'string' && item.color.trim() ? item.color.trim() : undefined,
        createdAt: Number(item.createdAt) || Date.now(),
        updatedAt: Number(item.updatedAt) || Date.now(),
      }))
      .slice(0, MAX_SAVED_COMBOS);
  } catch {
    return [];
  }
}

export function saveAppCombo(input: {
  id?: string;
  name: string;
  appIds: readonly string[];
  color?: string;
}): SavedAppCombo | null {
  const name = input.name.trim();
  const appIds = normalizeIds([...input.appIds]);
  if (!name || appIds.length === 0) return null;
  const storage = getSafeStorage();
  const now = Date.now();
  const current = readSavedAppCombos();
  const id =
    input.id?.trim() || `combo_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const existingIdx = current.findIndex((c) => c.id === id);
  const record: SavedAppCombo = {
    id,
    name: name.slice(0, 48),
    appIds,
    color: input.color?.trim() || (existingIdx >= 0 ? current[existingIdx].color : undefined),
    createdAt: existingIdx >= 0 ? current[existingIdx].createdAt : now,
    updatedAt: now,
  };
  const next =
    existingIdx >= 0
      ? [record, ...current.filter((c) => c.id !== id)]
      : [record, ...current];
  if (storage) {
    try {
      storage.setItem(SAVED_APP_COMBOS_KEY, JSON.stringify(next.slice(0, MAX_SAVED_COMBOS)));
    } catch {
      // ignore storage quota errors
    }
  }
  emitAppsUpdated();
  return record;
}

export function deleteAppCombo(comboId: string): SavedAppCombo[] {
  const storage = getSafeStorage();
  const next = readSavedAppCombos().filter((c) => c.id !== comboId);
  if (storage) {
    try {
      storage.setItem(SAVED_APP_COMBOS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  emitAppsUpdated();
  return next;
}

export function readComboColorOverrides(): Record<string, string> {
  const storage = getSafeStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(COMBO_COLORS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof key === 'string' && typeof val === 'string' && val.trim()) {
        out[key] = val.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function setComboColor(comboId: string, color: string): Record<string, string> {
  const cleanId = comboId.trim();
  const cleanColor = color.trim();
  const current = readComboColorOverrides();
  if (!cleanId || !cleanColor) return current;
  const next = { ...current, [cleanId]: cleanColor };
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(COMBO_COLORS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  const saved = readSavedAppCombos();
  if (saved.some((c) => c.id === cleanId)) {
    const updated = saved.map((c) =>
      c.id === cleanId ? { ...c, color: cleanColor, updatedAt: Date.now() } : c,
    );
    if (storage) {
      try {
        storage.setItem(SAVED_APP_COMBOS_KEY, JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
    }
  }
  emitAppsUpdated();
  return next;
}

export function readCustomApps(): ScenarioAppDef[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(CUSTOM_APPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ScenarioAppDef => {
        if (!item || typeof item !== 'object') return false;
        const row = item as Partial<ScenarioAppDef>;
        return (
          typeof row.id === 'string' &&
          row.id.trim().length > 0 &&
          (typeof row.nameZh === 'string' || typeof row.nameEn === 'string')
        );
      })
      .map((item) => ({ ...item, isCustom: true }))
      .slice(0, MAX_CUSTOM_APPS);
  } catch {
    return [];
  }
}

export function saveCustomApp(
  input: Omit<ScenarioAppDef, 'id' | 'isCustom'> & { id?: string },
): ScenarioAppDef {
  const now = Date.now();
  const current = readCustomApps();
  const cleanId =
    input.id?.trim() ||
    `custom-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const existing = current.find((a) => a.id === cleanId);
  const record: ScenarioAppDef = {
    ...input,
    id: cleanId,
    isCustom: true,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const next = [record, ...current.filter((a) => a.id !== cleanId)].slice(0, MAX_CUSTOM_APPS);
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(CUSTOM_APPS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  emitAppsUpdated();
  return record;
}

export function deleteCustomApp(appId: string): ScenarioAppDef[] {
  const storage = getSafeStorage();
  const next = readCustomApps().filter((a) => a.id !== appId);
  if (storage) {
    try {
      storage.setItem(CUSTOM_APPS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  emitAppsUpdated();
  return next;
}

export function readRecentAppIds(): string[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_APPS_KEY);
    if (!raw) return [];
    return normalizeIds(JSON.parse(raw)).slice(0, MAX_RECENT_APPS);
  } catch {
    return [];
  }
}

export function recordRecentAppUse(appIds: readonly string[]): string[] {
  const clean = normalizeIds([...appIds]);
  if (clean.length === 0) return readRecentAppIds();
  const next = Array.from(new Set([...clean, ...readRecentAppIds()])).slice(0, MAX_RECENT_APPS);
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(RECENT_APPS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  emitAppsUpdated();
  return next;
}
