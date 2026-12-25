import { getConnectionConfig } from '../../lib/connection';
import type { ScenarioAppDef } from './appsCatalog';

export const CUSTOM_APPS_KEY = 'mateone.apps.custom.v1';
export const SAVED_APP_COMBOS_KEY = 'mateone.apps.combos.v1';
export const COMBO_COLORS_KEY = 'mateone.apps.comboColors.v1';
export const RECENT_APPS_KEY = 'mateone.apps.recent.v1';
export const DELETED_APPS_IDS_KEY = 'mateone.apps.deletedIds.v1';
export const APPS_UPDATED_EVENT = 'mateone:apps-updated';

export interface PersistedAppsStateDto {
  customApps: ScenarioAppDef[];
  savedCombos: SavedAppCombo[];
  comboColors: Record<string, string>;
  recentAppIds: string[];
  deletedIds?: Record<string, number>;
  updatedAtMs: number;
}

const MAX_CUSTOM_APPS = 48;
const MAX_SAVED_COMBOS = 24;
const MAX_RECENT_APPS = 8;
const MAX_DELETED_IDS = 128;

let appsSyncTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightAppsHydrate: Promise<void> | null = null;
let lastAppsHydrateAtMs = 0;
let pagehideRegistered = false;

function capDeletedIds(raw: Record<string, number>): Record<string, number> {
  const entries = Object.entries(raw)
    .filter(([k, v]) => typeof k === 'string' && k.trim().length > 0 && Number.isFinite(v) && v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_DELETED_IDS);
  return Object.fromEntries(entries);
}

export function readDeletedAppIds(): Record<string, number> {
  const storage = getSafeStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(DELETED_APPS_IDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const ts = Number(v);
      if (k.trim() && Number.isFinite(ts) && ts > 0) out[k.trim()] = ts;
    }
    return capDeletedIds(out);
  } catch {
    return {};
  }
}

function writeDeletedAppIds(map: Record<string, number>): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(DELETED_APPS_IDS_KEY, JSON.stringify(capDeletedIds(map)));
  } catch {
    // ignore storage errors
  }
}

function markAppOrComboDeleted(id: string): void {
  const clean = id.trim();
  if (!clean) return;
  const next = readDeletedAppIds();
  next[clean] = Date.now();
  writeDeletedAppIds(next);
}

function clearDeletedAppId(id: string): void {
  const clean = id.trim();
  if (!clean) return;
  const next = readDeletedAppIds();
  if (clean in next) {
    delete next[clean];
    writeDeletedAppIds(next);
  }
}

function ensurePagehideFlushRegistered(): void {
  if (pagehideRegistered || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return;
  }
  pagehideRegistered = true;
  window.addEventListener('pagehide', () => {
    if (appsSyncTimer) {
      clearTimeout(appsSyncTimer);
      appsSyncTimer = null;
      flushAppsStateToRuntime({ keepalive: true });
    }
  });
}

function flushAppsStateToRuntime(opts?: { keepalive?: boolean }): void {
  if (typeof fetch !== 'function') return;
  try {
    const base = getConnectionConfig().localRuntimeUrl.replace(/\/+$/, '');
    const payload: PersistedAppsStateDto = {
      customApps: readCustomApps(),
      savedCombos: readSavedAppCombos(),
      comboColors: readComboColorOverrides(),
      recentAppIds: readRecentAppIds(),
      deletedIds: readDeletedAppIds(),
      updatedAtMs: Date.now(),
    };
    void fetch(`${base}/v1/apps/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: Boolean(opts?.keepalive),
      signal:
        !opts?.keepalive && typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
          ? AbortSignal.timeout(4000)
          : undefined,
    }).catch(() => {});
  } catch {
    // ignore offline/test env errors
  }
}

export function syncAppsStateToRuntime(): void {
  if (typeof fetch !== 'function') return;
  ensurePagehideFlushRegistered();
  if (appsSyncTimer) clearTimeout(appsSyncTimer);
  appsSyncTimer = setTimeout(() => {
    appsSyncTimer = null;
    flushAppsStateToRuntime();
  }, 150);
}

export function mergePersistedAppsState(
  remote: Partial<PersistedAppsStateDto>,
): { changedLocal: boolean; shouldPushRemote: boolean } {
  const storage = getSafeStorage();
  const localApps = readCustomApps();
  const localCombos = readSavedAppCombos();
  const localColors = readComboColorOverrides();
  const localRecent = readRecentAppIds();
  const localDeleted = readDeletedAppIds();

  const remoteApps = Array.isArray(remote.customApps)
    ? remote.customApps.filter(
        (x): x is ScenarioAppDef =>
          Boolean(x && typeof x === 'object' && typeof x.id === 'string' && x.id.trim()),
      )
    : [];
  const remoteCombos = Array.isArray(remote.savedCombos)
    ? remote.savedCombos.filter(
        (x): x is SavedAppCombo =>
          Boolean(
            x &&
              typeof x === 'object' &&
              typeof x.id === 'string' &&
              x.id.trim() &&
              Array.isArray(x.appIds),
          ),
      )
    : [];
  const remoteColors: Record<string, string> =
    remote.comboColors && typeof remote.comboColors === 'object' && !Array.isArray(remote.comboColors)
      ? remote.comboColors
      : {};
  const remoteRecent = normalizeIds(remote.recentAppIds);
  const remoteDeleted: Record<string, number> =
    remote.deletedIds && typeof remote.deletedIds === 'object' && !Array.isArray(remote.deletedIds)
      ? capDeletedIds(remote.deletedIds)
      : {};

  const remoteHasData =
    Boolean(remote.updatedAtMs && remote.updatedAtMs > 0) ||
    remoteApps.length > 0 ||
    remoteCombos.length > 0 ||
    Object.keys(remoteColors).length > 0 ||
    remoteRecent.length > 0 ||
    Object.keys(remoteDeleted).length > 0;
  const localHasData =
    localApps.length > 0 ||
    localCombos.length > 0 ||
    Object.keys(localColors).length > 0 ||
    localRecent.length > 0 ||
    Object.keys(localDeleted).length > 0;

  if (!remoteHasData && localHasData) {
    return { changedLocal: false, shouldPushRemote: true };
  }
  if (!remoteHasData && !localHasData) {
    return { changedLocal: false, shouldPushRemote: false };
  }

  const mergedDeletedRaw: Record<string, number> = { ...remoteDeleted };
  for (const [id, ts] of Object.entries(localDeleted)) {
    mergedDeletedRaw[id] = Math.max(mergedDeletedRaw[id] ?? 0, ts);
  }
  const mergedDeleted = capDeletedIds(mergedDeletedRaw);

  const mergeByUpdatedAt = <T extends { id: string; updatedAt?: number }>(
    local: T[],
    incoming: T[],
  ): T[] => {
    const map = new Map<string, T>();
    for (const item of incoming) map.set(item.id, item);
    for (const item of local) {
      const prev = map.get(item.id);
      if (!prev || (Number(item.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values()).filter(
      (item) => !(item.id in mergedDeleted) || (Number(item.updatedAt) || 0) > mergedDeleted[item.id],
    );
  };

  const mergedApps = mergeByUpdatedAt(localApps, remoteApps)
    .map((item) => ({ ...item, isCustom: true }))
    .slice(0, MAX_CUSTOM_APPS);
  const mergedCombos = mergeByUpdatedAt(localCombos, remoteCombos).slice(0, MAX_SAVED_COMBOS);
  const mergedColors = { ...remoteColors, ...localColors };
  const mergedRecent = Array.from(new Set([...localRecent, ...remoteRecent])).slice(
    0,
    MAX_RECENT_APPS,
  );

  const changedLocal =
    JSON.stringify(mergedApps) !== JSON.stringify(localApps) ||
    JSON.stringify(mergedCombos) !== JSON.stringify(localCombos) ||
    JSON.stringify(mergedColors) !== JSON.stringify(localColors) ||
    JSON.stringify(mergedRecent) !== JSON.stringify(localRecent) ||
    JSON.stringify(mergedDeleted) !== JSON.stringify(localDeleted);

  if (changedLocal && storage) {
    try {
      storage.setItem(CUSTOM_APPS_KEY, JSON.stringify(mergedApps));
      storage.setItem(SAVED_APP_COMBOS_KEY, JSON.stringify(mergedCombos));
      storage.setItem(COMBO_COLORS_KEY, JSON.stringify(mergedColors));
      storage.setItem(RECENT_APPS_KEY, JSON.stringify(mergedRecent));
      storage.setItem(DELETED_APPS_IDS_KEY, JSON.stringify(mergedDeleted));
    } catch {
      // ignore storage quota errors
    }
    emitAppsUpdated();
  }

  const shouldPushRemote =
    localHasData &&
    (JSON.stringify(mergedApps) !== JSON.stringify(remoteApps) ||
      JSON.stringify(mergedCombos) !== JSON.stringify(remoteCombos) ||
      JSON.stringify(mergedColors) !== JSON.stringify(remoteColors) ||
      JSON.stringify(mergedRecent) !== JSON.stringify(remoteRecent) ||
      JSON.stringify(mergedDeleted) !== JSON.stringify(remoteDeleted));

  return { changedLocal, shouldPushRemote };
}

export function hydrateAppsStateFromRuntime(opts?: { force?: boolean }): Promise<void> {
  if (typeof fetch !== 'function') return Promise.resolve();
  if (inFlightAppsHydrate) return inFlightAppsHydrate;
  if (!opts?.force && lastAppsHydrateAtMs > 0 && Date.now() - lastAppsHydrateAtMs < 10_000) {
    return Promise.resolve();
  }
  const base = getConnectionConfig().localRuntimeUrl.replace(/\/+$/, '');
  inFlightAppsHydrate = fetch(`${base}/v1/apps/state`, {
    signal:
      typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
        ? AbortSignal.timeout(3000)
        : undefined,
  })
    .then(async (res) => {
      if (!res.ok) return;
      const remote = (await res.json()) as Partial<PersistedAppsStateDto>;
      lastAppsHydrateAtMs = Date.now();
      const { shouldPushRemote } = mergePersistedAppsState(remote);
      if (shouldPushRemote) syncAppsStateToRuntime();
    })
    .catch(() => {})
    .finally(() => {
      inFlightAppsHydrate = null;
    });
  return inFlightAppsHydrate;
}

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
  clearDeletedAppId(record.id);
  emitAppsUpdated();
  syncAppsStateToRuntime();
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
  markAppOrComboDeleted(comboId);
  emitAppsUpdated();
  syncAppsStateToRuntime();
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
  syncAppsStateToRuntime();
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
  clearDeletedAppId(record.id);
  emitAppsUpdated();
  syncAppsStateToRuntime();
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
  markAppOrComboDeleted(appId);
  emitAppsUpdated();
  syncAppsStateToRuntime();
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
  syncAppsStateToRuntime();
  return next;
}
