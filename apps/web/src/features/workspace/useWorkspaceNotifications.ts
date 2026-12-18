import { useCallback, useEffect, useRef } from 'react';
import { useI18n } from '../../i18n';
import { dispatchDesktopAlert } from '../../lib/notifications';
import type { PendingPermissionItem } from '../../lib/engineeringApi';

export function useWorkspaceNotifications(params: {
  pendingPermissions: PendingPermissionItem[];
  onSelectSession?: (sessionId: string) => void;
}) {
  const { pendingPermissions, onSelectSession } = params;
  const { t } = useI18n();
  const seenPermissionIdsRef = useRef<Set<string>>(new Set());
  const onSelectSessionRef = useRef(onSelectSession);
  onSelectSessionRef.current = onSelectSession;

  useEffect(() => {
    const seen = seenPermissionIdsRef.current;
    for (const perm of pendingPermissions) {
      if (seen.has(perm.requestId)) continue;
      seen.add(perm.requestId);
      if (seen.size > 200) {
        const oldest = seen.values().next().value;
        if (oldest) seen.delete(oldest);
      }
      dispatchDesktopAlert({
        kind: 'permission',
        title: t('notifications.permissionTitle'),
        body: `${perm.harness}: ${perm.title}`,
        dedupeKey: `perm:${perm.requestId}`,
        onClick: perm.sessionId
          ? () => onSelectSessionRef.current?.(perm.sessionId!)
          : undefined,
      });
    }
  }, [pendingPermissions, t]);

  const notifyTurnOutcome = useCallback(
    (opts: {
      sessionId: string | null;
      title?: string | null;
      outcome: 'completed' | 'error';
      errorMessage?: string;
    }) => {
      if (opts.outcome === 'completed') {
        dispatchDesktopAlert({
          kind: 'complete',
          title: t('notifications.completeTitle'),
          body: opts.title || t('notifications.completeBodyFallback'),
          dedupeKey: `done:${opts.sessionId ?? 'active'}`,
          onClick: opts.sessionId
            ? () => onSelectSessionRef.current?.(opts.sessionId!)
            : undefined,
        });
      } else {
        dispatchDesktopAlert({
          kind: 'error',
          title: t('notifications.errorTitle'),
          body: opts.errorMessage || opts.title || t('notifications.errorBodyFallback'),
          dedupeKey: `err:${opts.sessionId ?? 'active'}`,
          onClick: opts.sessionId
            ? () => onSelectSessionRef.current?.(opts.sessionId!)
            : undefined,
        });
      }
    },
    [t],
  );

  return { notifyTurnOutcome };
}
