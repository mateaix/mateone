import { useEffect, type RefObject } from 'react';

export function useWorkspaceShortcuts(params: {
  streaming: boolean;
  triggerActiveRef?: RefObject<boolean>;
  onToggleInspector: () => void;
  onStopStream: () => void;
}) {
  const { streaming, triggerActiveRef, onToggleInspector, onStopStream } = params;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        onToggleInspector();
        return;
      }
      if (e.key === 'Escape' && streaming && !triggerActiveRef?.current && !e.isComposing) {
        if (document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        onStopStream();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [streaming, triggerActiveRef, onToggleInspector, onStopStream]);
}
