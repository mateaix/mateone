export const SIDEBAR_NAV_PREFS_KEY = 'mateone.sidebar.navPrefs.v1';

export type CustomizableNavId =
  | 'apps'
  | 'projects'
  | 'scheduler'
  | 'skills'
  | 'inbox'
  | 'goals'
  | 'orca'
  | 'prs'
  | 'workflows';

export const DEFAULT_NAV_ORDER: readonly CustomizableNavId[] = [
  'apps',
  'projects',
  'scheduler',
  'skills',
  'inbox',
  'goals',
  'orca',
  'prs',
  'workflows',
];

export const DEFAULT_PINNED_NAV_IDS: readonly CustomizableNavId[] = ['apps', 'projects', 'scheduler'];

const VALID_NAV_ID_SET = new Set<string>(DEFAULT_NAV_ORDER);

export interface SidebarNavPrefs {
  order: CustomizableNavId[];
  pinnedIds: CustomizableNavId[];
  hiddenIds: CustomizableNavId[];
}

export function getDefaultSidebarNavPrefs(): SidebarNavPrefs {
  return {
    order: [...DEFAULT_NAV_ORDER],
    pinnedIds: [...DEFAULT_PINNED_NAV_IDS],
    hiddenIds: [],
  };
}

function isValidNavId(val: unknown): val is CustomizableNavId {
  return typeof val === 'string' && VALID_NAV_ID_SET.has(val);
}

export function normalizeSidebarNavPrefs(raw: unknown): SidebarNavPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return getDefaultSidebarNavPrefs();
  }
  const obj = raw as Record<string, unknown>;
  const seenOrder = new Set<CustomizableNavId>();
  const order: CustomizableNavId[] = [];
  if (Array.isArray(obj.order)) {
    for (const item of obj.order) {
      if (isValidNavId(item) && !seenOrder.has(item)) {
        seenOrder.add(item);
        order.push(item);
      }
    }
  }
  for (const fallbackId of DEFAULT_NAV_ORDER) {
    if (!seenOrder.has(fallbackId)) {
      order.push(fallbackId);
    }
  }

  const hiddenSet = new Set<CustomizableNavId>();
  if (Array.isArray(obj.hiddenIds)) {
    for (const item of obj.hiddenIds) {
      if (isValidNavId(item)) hiddenSet.add(item);
    }
  }

  const pinnedSet = new Set<CustomizableNavId>();
  if (Array.isArray(obj.pinnedIds)) {
    for (const item of obj.pinnedIds) {
      if (isValidNavId(item) && !hiddenSet.has(item)) {
        pinnedSet.add(item);
      }
    }
  } else {
    for (const id of DEFAULT_PINNED_NAV_IDS) {
      if (!hiddenSet.has(id)) pinnedSet.add(id);
    }
  }

  return {
    order,
    pinnedIds: order.filter((id) => pinnedSet.has(id)),
    hiddenIds: order.filter((id) => hiddenSet.has(id)),
  };
}

export function readSidebarNavPrefs(): SidebarNavPrefs {
  if (typeof window === 'undefined') return getDefaultSidebarNavPrefs();
  try {
    const raw = window.localStorage.getItem(SIDEBAR_NAV_PREFS_KEY);
    if (!raw) return getDefaultSidebarNavPrefs();
    return normalizeSidebarNavPrefs(JSON.parse(raw));
  } catch {
    return getDefaultSidebarNavPrefs();
  }
}

export function writeSidebarNavPrefs(prefs: SidebarNavPrefs): SidebarNavPrefs {
  const normalized = normalizeSidebarNavPrefs(prefs);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SIDEBAR_NAV_PREFS_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
  }
  return normalized;
}

export function reorderSidebarNavIds(
  order: readonly CustomizableNavId[],
  fromIdx: number,
  toIdx: number,
): CustomizableNavId[] {
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= order.length ||
    toIdx >= order.length
  ) {
    return [...order];
  }
  const next = [...order];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function togglePinnedNavId(
  prefs: SidebarNavPrefs,
  id: CustomizableNavId,
): SidebarNavPrefs {
  const isPinned = prefs.pinnedIds.includes(id);
  const pinnedIds = isPinned
    ? prefs.pinnedIds.filter((item) => item !== id)
    : [...prefs.pinnedIds, id];
  const hiddenIds = isPinned ? prefs.hiddenIds : prefs.hiddenIds.filter((item) => item !== id);
  return normalizeSidebarNavPrefs({ ...prefs, pinnedIds, hiddenIds });
}

export function toggleHiddenNavId(
  prefs: SidebarNavPrefs,
  id: CustomizableNavId,
): SidebarNavPrefs {
  const isHidden = prefs.hiddenIds.includes(id);
  const hiddenIds = isHidden
    ? prefs.hiddenIds.filter((item) => item !== id)
    : [...prefs.hiddenIds, id];
  const pinnedIds = isHidden ? prefs.pinnedIds : prefs.pinnedIds.filter((item) => item !== id);
  return normalizeSidebarNavPrefs({ ...prefs, pinnedIds, hiddenIds });
}

export function resetSidebarNavPrefs(): SidebarNavPrefs {
  return writeSidebarNavPrefs(getDefaultSidebarNavPrefs());
}
