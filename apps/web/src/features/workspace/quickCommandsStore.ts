import type { QuickCommandItem } from '../../lib/engineeringApi';

export interface CustomQuickCommand {
  id: string;
  label: string;
  command: string;
  appendEnter: boolean;
  createdAtMs: number;
}

export interface WorkspaceQuickCommandsState {
  pinnedIds: string[];
  customCommands: CustomQuickCommand[];
  autoRunDiscovered: boolean;
}

const STORAGE_PREFIX = 'mateone.quickCommands.v1:';

const DEFAULT_STATE: WorkspaceQuickCommandsState = {
  pinnedIds: [],
  customCommands: [],
  autoRunDiscovered: true,
};

function storageKeyForRoot(workspaceRoot: string): string {
  const clean = workspaceRoot.trim().replace(/\/+$/, '') || 'default';
  return `${STORAGE_PREFIX}${clean}`;
}

export function readQuickCommandsState(workspaceRoot: string): WorkspaceQuickCommandsState {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_STATE, pinnedIds: [], customCommands: [] };
  }
  try {
    const raw = localStorage.getItem(storageKeyForRoot(workspaceRoot));
    if (!raw) return { ...DEFAULT_STATE, pinnedIds: [], customCommands: [] };
    const parsed = JSON.parse(raw) as Partial<WorkspaceQuickCommandsState>;
    return {
      pinnedIds: Array.isArray(parsed.pinnedIds)
        ? parsed.pinnedIds.filter((x): x is string => typeof x === 'string')
        : [],
      customCommands: Array.isArray(parsed.customCommands)
        ? parsed.customCommands.filter(
            (c): c is CustomQuickCommand =>
              Boolean(c && typeof c.id === 'string' && typeof c.command === 'string'),
          )
        : [],
      autoRunDiscovered:
        typeof parsed.autoRunDiscovered === 'boolean' ? parsed.autoRunDiscovered : true,
    };
  } catch {
    return { ...DEFAULT_STATE, pinnedIds: [], customCommands: [] };
  }
}

export function writeQuickCommandsState(
  workspaceRoot: string,
  state: WorkspaceQuickCommandsState,
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKeyForRoot(workspaceRoot), JSON.stringify(state));
  } catch {
    // ignore storage quota failures
  }
}

export function togglePinQuickCommand(
  state: WorkspaceQuickCommandsState,
  commandId: string,
): WorkspaceQuickCommandsState {
  const exists = state.pinnedIds.includes(commandId);
  const pinnedIds = exists
    ? state.pinnedIds.filter((id) => id !== commandId)
    : [commandId, ...state.pinnedIds];
  return { ...state, pinnedIds };
}

export function addCustomQuickCommand(
  state: WorkspaceQuickCommandsState,
  input: { label: string; command: string; appendEnter?: boolean },
): WorkspaceQuickCommandsState {
  const cmd = input.command.trim();
  if (!cmd) return state;
  const label = input.label.trim() || cmd;
  const nextItem: CustomQuickCommand = {
    id: `custom:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    command: cmd,
    appendEnter: input.appendEnter ?? true,
    createdAtMs: Date.now(),
  };
  return {
    ...state,
    customCommands: [nextItem, ...state.customCommands.filter((c) => c.command !== cmd)].slice(
      0,
      20,
    ),
  };
}

export function removeCustomQuickCommand(
  state: WorkspaceQuickCommandsState,
  id: string,
): WorkspaceQuickCommandsState {
  return {
    ...state,
    pinnedIds: state.pinnedIds.filter((pid) => pid !== id),
    customCommands: state.customCommands.filter((c) => c.id !== id),
  };
}

export interface MergedQuickCommand {
  id: string;
  label: string;
  command: string;
  source: string;
  category: string;
  pinned: boolean;
  isCustom: boolean;
  appendEnter: boolean;
}

export function mergeAndOrderQuickCommands(
  discovered: QuickCommandItem[],
  state: WorkspaceQuickCommandsState,
): MergedQuickCommand[] {
  const pinnedSet = new Set(state.pinnedIds);
  const customEntries: MergedQuickCommand[] = state.customCommands.map((c) => ({
    id: c.id,
    label: c.label,
    command: c.command,
    source: 'custom',
    category: 'other',
    pinned: true,
    isCustom: true,
    appendEnter: c.appendEnter,
  }));

  const discoveredEntries: MergedQuickCommand[] = discovered.map((d) => ({
    id: d.id,
    label: d.label,
    command: d.command,
    source: d.source,
    category: d.category,
    pinned: pinnedSet.has(d.id),
    isCustom: false,
    appendEnter: state.autoRunDiscovered,
  }));

  discoveredEntries.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return 0;
  });

  return [...customEntries, ...discoveredEntries];
}
