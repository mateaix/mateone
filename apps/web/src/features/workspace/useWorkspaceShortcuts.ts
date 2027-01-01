import { useEffect, type RefObject } from 'react';

export type WorkspaceShortcutAction = 'toggle-inspector' | 'close-inspector' | 'stop-stream' | null;

export function resolveWorkspaceShortcutAction(
  e: {
    key: string;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
    isComposing?: boolean;
  },
  ctx: {
    streaming: boolean;
    inspectorOpen: boolean;
    triggerActive: boolean;
    hasOpenDialog: boolean;
  },
): WorkspaceShortcutAction {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.altKey && !e.shiftKey && e.key === '\\') {
    return 'toggle-inspector';
  }
  if (
    mod &&
    !e.altKey &&
    !e.shiftKey &&
    e.key.toLowerCase() === 'w' &&
    ctx.inspectorOpen &&
    !ctx.hasOpenDialog
  ) {
    return 'close-inspector';
  }
  if (
    e.key === 'Escape' &&
    ctx.streaming &&
    !ctx.triggerActive &&
    !e.isComposing &&
    !ctx.hasOpenDialog
  ) {
    return 'stop-stream';
  }
  return null;
}

export function useWorkspaceShortcuts(params: {
  streaming: boolean;
  inspectorOpen?: boolean;
  triggerActiveRef?: RefObject<boolean>;
  onToggleInspector: () => void;
  onCloseInspector?: () => void;
  onStopStream: () => void;
}) {
  const {
    streaming,
    inspectorOpen = false,
    triggerActiveRef,
    onToggleInspector,
    onCloseInspector,
    onStopStream,
  } = params;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = resolveWorkspaceShortcutAction(e, {
        streaming,
        inspectorOpen,
        triggerActive: Boolean(triggerActiveRef?.current),
        hasOpenDialog: Boolean(document.querySelector('[role="dialog"]')),
      });
      if (action === 'toggle-inspector') {
        e.preventDefault();
        onToggleInspector();
      } else if (action === 'close-inspector') {
        e.preventDefault();
        (onCloseInspector ?? onToggleInspector)();
      } else if (action === 'stop-stream') {
        e.preventDefault();
        onStopStream();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [streaming, inspectorOpen, triggerActiveRef, onToggleInspector, onCloseInspector, onStopStream]);
}
