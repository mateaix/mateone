import { useCallback, useEffect, useRef } from 'react';
import { useI18n } from '../../i18n';
import { dispatchDesktopAlert } from '../../lib/notifications';
import type { PendingPermissionItem } from '../../lib/engineeringApi';

export function useWorkspaceNotifications(params: {
  pendingPermissions: PendingPermissionItem[];
  onSelectSession?: (sessionId: string) => void;
}) {
  const { t } = useI18n();
  const seenPermissionIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    for (const perm of params.pendingPermissions) {
      if (seenPermissionIdsRef.current.has(perm.requestId)) continue;
      seenPermissionIdsRef.current.add(perm.requestId);
      dispatchDesktopAlert({
        kind: 'permission',
        title: t('notifications.permissionTitle'),
        body: `${perm.harness}: ${perm.title}`,
        dedupeKey: `perm:${perm.requestId}`,
        onClick: perm.sessionId
          ? () => params.onSelectSession?.(perm.sessionId!)
          : undefined,
      });
    }
  }, [params, t]);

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
            ? () => params.onSelectSession?.(opts.sessionId!)
            : undefined,
        });
      } else {
        dispatchDesktopAlert({
          kind: 'error',
          title: t('notifications.errorTitle'),
          body: opts.errorMessage || opts.title || t('notifications.errorBodyFallback'),
          dedupeKey: `err:${opts.sessionId ?? 'active'}`,
          onClick: opts.sessionId
            ? () => params.onSelectSession?.(opts.sessionId!)
            : undefined,
        });
      }
    },
    [params, t],
  );

  return { notifyTurnOutcome };
}
