import { useEffect, type RefObject } from 'react';
import {
  getImeGuardState,
  isImeKeyEvent,
  recordImeCompositionEnd,
  recordImeCompositionStart,
} from './imeGuard';

export type WorkspaceShortcutAction = 'toggle-inspector' | 'close-inspector' | 'stop-stream' | null;

export type InspectorCloseStep = 'close-file' | 'clear-changeset' | 'close-inspector';

export function resolveInspectorCloseStep(ctx: {
  inspectorTab: 'files' | 'diff' | 'terminal' | 'monitor';
  hasSelectedFile: boolean;
  hasInspectedChangeSet: boolean;
}): InspectorCloseStep {
  if (ctx.inspectorTab === 'files' && ctx.hasSelectedFile) {
    return 'close-file';
  }
  if (ctx.inspectorTab === 'diff' && ctx.hasInspectedChangeSet) {
    return 'clear-changeset';
  }
  return 'close-inspector';
}

export function resolveWorkspaceShortcutAction(
  e: {
    key: string;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
    isComposing?: boolean;
    keyCode?: number;
    which?: number;
    recentlyEndedComposition?: boolean;
  },
  ctx: {
    streaming: boolean;
    stopping?: boolean;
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
    !ctx.stopping &&
    !ctx.triggerActive &&
    !e.recentlyEndedComposition &&
    !isImeKeyEvent(e) &&
    !ctx.hasOpenDialog
  ) {
    return 'stop-stream';
  }
  return null;
}

export function useWorkspaceShortcuts(params: {
  streaming: boolean;
  stopping?: boolean;
  inspectorOpen?: boolean;
  triggerActiveRef?: RefObject<boolean>;
  onToggleInspector: () => void;
  onCloseInspector?: () => void;
  onStopStream: () => void;
}) {
  const {
    streaming,
    stopping = false,
    inspectorOpen = false,
    triggerActiveRef,
    onToggleInspector,
    onCloseInspector,
    onStopStream,
  } = params;

  useEffect(() => {
    const onCompositionStart = () => recordImeCompositionStart();
    const onCompositionEnd = () => recordImeCompositionEnd();
    const onKeyDown = (e: KeyboardEvent) => {
      const imeState = getImeGuardState();
      const action = resolveWorkspaceShortcutAction(
        {
          key: e.key,
          metaKey: e.metaKey,
          ctrlKey: e.ctrlKey,
          altKey: e.altKey,
          shiftKey: e.shiftKey,
          isComposing: e.isComposing,
          keyCode: e.keyCode,
          which: e.which,
          recentlyEndedComposition: isImeKeyEvent(e, imeState),
        },
        {
          streaming,
          stopping,
          inspectorOpen,
          triggerActive: Boolean(triggerActiveRef?.current),
          hasOpenDialog: Boolean(document.querySelector('[role="dialog"]')),
        },
      );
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
    window.addEventListener('compositionstart', onCompositionStart, true);
    window.addEventListener('compositionend', onCompositionEnd, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('compositionstart', onCompositionStart, true);
      window.removeEventListener('compositionend', onCompositionEnd, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [streaming, stopping, inspectorOpen, triggerActiveRef, onToggleInspector, onCloseInspector, onStopStream]);
}
