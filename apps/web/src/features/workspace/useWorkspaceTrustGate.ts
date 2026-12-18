import { useCallback, useState } from 'react';
import {
  needsWorkspaceTrustPrompt,
  normalizeWorkspacePath,
  trustWorkspace,
} from './workspaceTrust';

export interface PendingTrustPayload {
  promptOverride?: string;
  extraChips?: unknown[];
  options?: Record<string, unknown>;
}

export function useWorkspaceTrustGate(params: {
  workspaceRoot: string;
  cliPermissionMode: 'default' | 'plan' | 'acceptEdits';
  onSetPermissionMode: (next: 'default' | 'plan' | 'acceptEdits') => void;
  isCliTurnForSelection: (selection: string) => boolean;
  activeSelection: string;
  onDispatchTurn: (payload: PendingTrustPayload, trustBypass?: boolean) => void;
}) {
  const [pending, setPending] = useState<PendingTrustPayload | null>(null);

  const checkOrPrompt = useCallback(
    (payload: PendingTrustPayload): boolean => {
      const sel = (payload.options?.selectionOverride as string | undefined) ?? params.activeSelection;
      const perm =
        (payload.options?.permissionOverride as string | undefined) ?? params.cliPermissionMode;
      if (
        needsWorkspaceTrustPrompt({
          workspaceRoot: params.workspaceRoot,
          isLocalCliOrTool: params.isCliTurnForSelection(sel),
          permissionMode: perm,
        })
      ) {
        setPending(payload);
        return false;
      }
      return true;
    },
    [params],
  );

  const trustAndContinue = useCallback(() => {
    if (!pending) return;
    trustWorkspace(params.workspaceRoot);
    const copy = pending;
    setPending(null);
    params.onDispatchTurn(copy, true);
  }, [params, pending]);

  const planModeAndContinue = useCallback(() => {
    if (!pending) return;
    params.onSetPermissionMode('plan');
    const copy: PendingTrustPayload = {
      ...pending,
      options: { ...(pending.options ?? {}), permissionOverride: 'plan' },
    };
    setPending(null);
    params.onDispatchTurn(copy, true);
  }, [params, pending]);

  const cancelTrust = useCallback(() => setPending(null), []);

  return {
    checkOrPrompt,
    modalProps: {
      open: Boolean(pending),
      workspacePath: normalizeWorkspacePath(params.workspaceRoot) || '.',
      onTrustAndContinue: trustAndContinue,
      onPlanModeAndContinue: planModeAndContinue,
      onCancel: cancelTrust,
    },
  };
}
