export type ComposerRuntimeStatusKind =
  | 'stopping'
  | 'reconnecting'
  | 'waiting_permission'
  | 'queued_waiting'
  | 'background_goal'
  | 'none';

export interface ComposerRuntimeStatus {
  kind: ComposerRuntimeStatusKind;
  count?: number;
}

export function resolveComposerRuntimeStatus(input: {
  streaming: boolean;
  stopping: boolean;
  reconnecting: boolean;
  pendingPermissionsCount: number;
  queuedCount: number;
  queueHeld: boolean;
  activeBackgroundGoalCount: number;
}): ComposerRuntimeStatus {
  if (input.streaming && input.stopping) {
    return { kind: 'stopping' };
  }
  if (input.streaming && input.reconnecting) {
    return { kind: 'reconnecting' };
  }
  if (input.pendingPermissionsCount > 0) {
    return { kind: 'waiting_permission', count: input.pendingPermissionsCount };
  }
  if (!input.streaming && input.queuedCount > 0 && !input.queueHeld) {
    return { kind: 'queued_waiting', count: input.queuedCount };
  }
  if (!input.streaming && input.activeBackgroundGoalCount > 0) {
    return { kind: 'background_goal', count: input.activeBackgroundGoalCount };
  }
  return { kind: 'none' };
}
