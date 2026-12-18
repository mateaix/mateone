import { useCallback, useRef, useState } from 'react';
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
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const checkOrPrompt = useCallback((payload: PendingTrustPayload): boolean => {
    const p = paramsRef.current;
    const sel = (payload.options?.selectionOverride as string | undefined) ?? p.activeSelection;
    const perm = (payload.options?.permissionOverride as string | undefined) ?? p.cliPermissionMode;
    if (
      needsWorkspaceTrustPrompt({
        workspaceRoot: p.workspaceRoot,
        isLocalCliOrTool: p.isCliTurnForSelection(sel),
        permissionMode: perm,
      })
    ) {
      setPending(payload);
      return false;
    }
    return true;
  }, []);

  const trustAndContinue = useCallback(() => {
    if (!pending) return;
    const p = paramsRef.current;
    trustWorkspace(p.workspaceRoot);
    const copy = pending;
    setPending(null);
    p.onDispatchTurn(copy, true);
  }, [pending]);

  const planModeAndContinue = useCallback(() => {
    if (!pending) return;
    const p = paramsRef.current;
    p.onSetPermissionMode('plan');
    const copy: PendingTrustPayload = {
      ...pending,
      options: { ...(pending.options ?? {}), permissionOverride: 'plan' },
    };
    setPending(null);
    p.onDispatchTurn(copy, true);
  }, [pending]);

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
