import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cleanupWorktreeSafe,
  evictRuntimePools,
  fetchRuntimeResources,
  fetchSessionChangeSetsSummary,
  isolateSessionWorktree,
  listGitWorktrees,
  reapplyTurnChangeSet,
  resolveCliPermission,
  revertTurnChangeSet,
  type GitWorktreeItem,
  type PendingPermissionItem,
  type RuntimeResourceSnapshot,
  type TurnChangeSetItem,
} from '../../lib/engineeringApi';
import { createProjectCheckpoint } from '../projects/projectsApi';
import {
  AUTO_CHECKPOINT_EVENT,
  refreshProjectDocsCache,
} from '../projects/projectQualityLoop';
import { findProjectByRootPath } from '../projects/projectsStore';
import { cancelLocalCliTurn } from '../../lib/localRuntime';
import {
  clearSessionUnread,
  markSessionUnread,
  readUnreadSessionMap,
  shouldMarkSessionUnreadOnFinish,
} from '../../components/sidebarUnread';
import type { PermissionCardEntry } from './TurnPermissionCard';
import {
  beginDecisionInFlight,
  getDecisionInFlight,
} from './inFlightDecisionStore';

export function shouldAutoRefreshOpenDiff(params: {
  inspectorOpen: boolean;
  inspectorTab: 'files' | 'diff' | 'terminal' | 'monitor';
  nowMs: number;
  lastRefreshAtMs: number;
  minIntervalMs?: number;
}): boolean {
  if (!params.inspectorOpen || (params.inspectorTab !== 'diff' && params.inspectorTab !== 'files')) {
    return false;
  }
  const minInterval = params.minIntervalMs ?? 400;
  return params.nowMs - params.lastRefreshAtMs >= minInterval;
}

export function shouldAutoRefreshDiffOnStreamingChange(params: {
  wasStreaming: boolean;
  isStreaming: boolean;
  inspectorOpen: boolean;
  inspectorTab: 'files' | 'diff' | 'terminal' | 'monitor';
}): boolean {
  return (
    params.wasStreaming &&
    !params.isStreaming &&
    params.inspectorOpen &&
    (params.inspectorTab === 'diff' || params.inspectorTab === 'files')
  );
}

export function useWorkspaceEngineering(params: {
  selectedId: string | null;
  workspaceRoot: string;
  onWorkspaceRootChange: (next: string) => void;
  inspectorOpen: boolean;
  inspectorTab: 'files' | 'diff' | 'terminal' | 'monitor';
  streaming?: boolean;
  onRefreshDiff?: () => void;
  t: (key: string) => string;
}) {
  const {
    selectedId,
    workspaceRoot,
    onWorkspaceRootChange,
    inspectorOpen,
    inspectorTab,
    streaming = false,
    onRefreshDiff,
    t,
  } = params;

  const [permissionCards, setPermissionCards] = useState<PermissionCardEntry[]>([]);
  const [turnChangeSets, setTurnChangeSets] = useState<TurnChangeSetItem[]>([]);
  const [inspectedChangeSet, setInspectedChangeSet] = useState<TurnChangeSetItem | null>(null);
  const [liveUsage, setLiveUsage] = useState<{ inputTokens: number; outputTokens: number }>({
    inputTokens: 0,
    outputTokens: 0,
  });

  const [worktrees, setWorktrees] = useState<GitWorktreeItem[]>([]);
  const [worktreeBusy, setWorktreeBusy] = useState(false);
  const [worktreeError, setWorktreeError] = useState<string | null>(null);
  const [pendingForceCleanup, setPendingForceCleanup] = useState<{
    path: string;
    branch: string;
    reason: string;
  } | null>(null);

  const [resourceSnapshot, setResourceSnapshot] = useState<RuntimeResourceSnapshot | null>(null);
  const [resourceLoading, setResourceLoading] = useState(false);
  const [resourceError, setResourceError] = useState<string | null>(null);
  const [evictNotice, setEvictNotice] = useState<string | null>(null);
  const localResolversRef = useRef<
    Map<string, (decision: 'allow_once' | 'allow_session' | 'reject') => void>
  >(new Map());
  const prevStreamingRef = useRef(false);
  const checkpointInFlightRef = useRef(false);
  const inspectorDiffRef = useRef({ inspectorOpen, inspectorTab, onRefreshDiff });
  inspectorDiffRef.current = { inspectorOpen, inspectorTab, onRefreshDiff };
  const lastAutoDiffRefreshAtRef = useRef(0);

  const triggerOpenDiffRefresh = useCallback(() => {
    const nowMs = Date.now();
    const { inspectorOpen: open, inspectorTab: tab, onRefreshDiff: refresh } = inspectorDiffRef.current;
    if (
      !shouldAutoRefreshOpenDiff({
        inspectorOpen: open,
        inspectorTab: tab,
        nowMs,
        lastRefreshAtMs: lastAutoDiffRefreshAtRef.current,
      })
    ) {
      return;
    }
    lastAutoDiffRefreshAtRef.current = nowMs;
    refresh?.();
  }, []);

  useEffect(() => {
    const project = findProjectByRootPath(workspaceRoot);
    if (!project) return;
    const effectiveRoot = workspaceRoot.trim() || project.rootPath;
    void refreshProjectDocsCache(effectiveRoot);
  }, [workspaceRoot]);

  const rejectAllLocalPending = useCallback(() => {
    const map = localResolversRef.current;
    if (map.size === 0) return;
    const resolvers = Array.from(map.values());
    map.clear();
    for (const resolve of resolvers) {
      resolve('reject');
    }
  }, []);

  useEffect(() => {
    return () => {
      rejectAllLocalPending();
    };
  }, [rejectAllLocalPending]);

  useEffect(() => {
    const isStreaming = Boolean(streaming);
    const wasStreaming = prevStreamingRef.current;
    if (isStreaming && !wasStreaming) {
      rejectAllLocalPending();
      setPermissionCards([]);
      setLiveUsage({ inputTokens: 0, outputTokens: 0 });
    } else if (wasStreaming && !isStreaming) {
      if (
        shouldAutoRefreshDiffOnStreamingChange({
          wasStreaming,
          isStreaming,
          inspectorOpen: inspectorDiffRef.current.inspectorOpen,
          inspectorTab: inspectorDiffRef.current.inspectorTab,
        })
      ) {
        triggerOpenDiffRefresh();
      }
      const activeProject = findProjectByRootPath(workspaceRoot);
      if (activeProject && !checkpointInFlightRef.current) {
        const checkpointRoot = workspaceRoot.trim() || activeProject.rootPath;
        checkpointInFlightRef.current = true;
        void createProjectCheckpoint(checkpointRoot)
          .then((res) => {
            if (res.committed) {
              window.dispatchEvent(
                new CustomEvent(AUTO_CHECKPOINT_EVENT, {
                  detail: {
                    projectId: activeProject.id,
                    projectName: activeProject.name,
                    rootPath: checkpointRoot,
                    shortHash: res.shortHash,
                    changedFilesCount: res.changedFilesCount,
                    timestampMs: res.timestampMs,
                  },
                }),
              );
              void refreshProjectDocsCache(checkpointRoot);
            }
          })
          .catch(() => {
            // Silent fail — never interrupt the user for invisible background backup
          })
          .finally(() => {
            checkpointInFlightRef.current = false;
          });
      }
    }
    prevStreamingRef.current = isStreaming;
  }, [streaming, triggerOpenDiffRefresh, workspaceRoot]);

  useEffect(() => {
    rejectAllLocalPending();
    setPermissionCards([]);
    setInspectedChangeSet(null);
    setLiveUsage({ inputTokens: 0, outputTokens: 0 });
    if (!selectedId) {
      setTurnChangeSets([]);
      return;
    }
    let cancelled = false;
    void fetchSessionChangeSetsSummary(selectedId)
      .then((res) => {
        if (!cancelled) setTurnChangeSets(res.changeSets);
      })
      .catch(() => {
        if (!cancelled) setTurnChangeSets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const handlePermissionRequest = useCallback(
    (item: PendingPermissionItem) => {
      const targetSid = item.sessionId || selectedId;
      if (targetSid && shouldMarkSessionUnreadOnFinish(targetSid, selectedId)) {
        markSessionUnread(targetSid, 'awaiting', item.title);
      }
      setPermissionCards((prev) => {
        if (prev.some((p) => p.requestId === item.requestId)) return prev;
        return [...prev, { ...item, sessionId: item.sessionId ?? selectedId, status: 'pending', errorText: null }];
      });
    },
    [selectedId],
  );

  const handlePermissionResolved = useCallback(
    (ev: { requestId: string; decision: string }) => {
      const label =
        ev.decision === 'allow_session'
          ? t('eng.perm.approvedSession')
          : ev.decision === 'reject'
            ? t('eng.perm.denied')
            : t('eng.perm.approvedOnce');
      setPermissionCards((prev) =>
        prev.map((c) =>
          c.requestId === ev.requestId
            ? {
                ...c,
                status: ev.decision === 'reject' ? 'rejected' : 'allowed',
                resolvedLabel: label,
              }
            : c,
        ),
      );
      if (selectedId && readUnreadSessionMap()[selectedId]?.reason === 'awaiting') {
        clearSessionUnread(selectedId);
      }
    },
    [selectedId, t],
  );

  const requestLocalPermission = useCallback(
    (
      item: PendingPermissionItem,
      signal?: AbortSignal,
    ): Promise<'allow_once' | 'allow_session' | 'reject'> => {
      if (signal?.aborted) {
        return Promise.resolve('reject');
      }
      return new Promise((resolve) => {
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          localResolversRef.current.delete(item.requestId);
          handlePermissionResolved({ requestId: item.requestId, decision: 'reject' });
          resolve('reject');
        };
        const finish = (decision: 'allow_once' | 'allow_session' | 'reject') => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          resolve(decision);
        };
        localResolversRef.current.set(item.requestId, finish);
        signal?.addEventListener('abort', onAbort, { once: true });
        handlePermissionRequest(item);
      });
    },
    [handlePermissionRequest, handlePermissionResolved],
  );

  const handleResolvePermission = useCallback(
    async (
      requestId: string,
      decision: 'allow_once' | 'allow_session' | 'reject',
      optionId?: string,
    ) => {
      const decisionKey = `${selectedId ?? 'global'}:${requestId}`;
      if (getDecisionInFlight(decisionKey)) return;
      const localResolver = localResolversRef.current.get(requestId);
      if (localResolver) {
        localResolversRef.current.delete(requestId);
        localResolver(decision);
        handlePermissionResolved({ requestId, decision });
        return;
      }
      const finishDecision = beginDecisionInFlight(decisionKey, decision);
      setPermissionCards((prev) =>
        prev.map((c) =>
          c.requestId === requestId ? { ...c, status: 'resolving', errorText: null } : c,
        ),
      );
      try {
        await resolveCliPermission(requestId, decision, optionId, selectedId ?? undefined);
        handlePermissionResolved({ requestId, decision });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setPermissionCards((prev) =>
          prev.map((c) =>
            c.requestId === requestId ? { ...c, status: 'pending', errorText: message } : c,
          ),
        );
      } finally {
        finishDecision();
      }
    },
    [handlePermissionResolved, selectedId],
  );

  const handleTurnChangeSet = useCallback(
    (cs: TurnChangeSetItem) => {
      setTurnChangeSets((prev) => {
        const idx = prev.findIndex((item) => item.turnId === cs.turnId);
        if (idx === -1) return [...prev, cs];
        return prev.map((item, i) => (i === idx ? cs : item));
      });
      triggerOpenDiffRefresh();
    },
    [triggerOpenDiffRefresh],
  );

  const refreshSessionChangeSets = useCallback(async (sid: string) => {
    try {
      const res = await fetchSessionChangeSetsSummary(sid);
      setTurnChangeSets(res.changeSets);
    } catch {
      // keep current state on transient failure
    }
  }, []);

  const broadcastChangeSetSync = useCallback((sid: string, turnId: string) => {
    const payload = { sessionId: sid, turnId, ts: Date.now() };
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mateone:changeset-sync', { detail: payload }));
    }
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel('mateone:changeset-sync');
        ch.postMessage(payload);
        ch.close();
      } catch {
        // ignore BroadcastChannel restrictions
      }
    }
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const onWindowSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ sessionId?: string }>).detail;
      if (detail?.sessionId === selectedId) {
        void refreshSessionChangeSets(selectedId);
        onRefreshDiff?.();
      }
    };
    window.addEventListener('mateone:changeset-sync', onWindowSync);
    let ch: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        ch = new BroadcastChannel('mateone:changeset-sync');
        ch.onmessage = (msg) => {
          const data = msg.data as { sessionId?: string } | null;
          if (data?.sessionId === selectedId) {
            void refreshSessionChangeSets(selectedId);
            onRefreshDiff?.();
          }
        };
      } catch {
        ch = null;
      }
    }
    return () => {
      window.removeEventListener('mateone:changeset-sync', onWindowSync);
      ch?.close();
    };
  }, [onRefreshDiff, refreshSessionChangeSets, selectedId]);

  const handleRevertTurnChangeSet = useCallback(
    async (turnId: string, path?: string) => {
      const sid = selectedId || turnChangeSets.find((c) => c.turnId === turnId)?.sessionId || turnId;
      const res = await revertTurnChangeSet(sid, turnId, workspaceRoot.trim() || '.', path);
      setTurnChangeSets((prev) =>
        prev.map((item) => {
          if (item.turnId !== turnId) return item;
          const merged = Array.from(new Set([...(item.revertedPaths ?? []), ...res.revertedPaths]));
          return { ...item, revertedPaths: merged };
        }),
      );
      broadcastChangeSetSync(sid, turnId);
      onRefreshDiff?.();
    },
    [broadcastChangeSetSync, onRefreshDiff, selectedId, turnChangeSets, workspaceRoot],
  );

  const handleReapplyTurnChangeSet = useCallback(
    async (turnId: string, path?: string) => {
      const sid = selectedId || turnChangeSets.find((c) => c.turnId === turnId)?.sessionId || turnId;
      const res = await reapplyTurnChangeSet(sid, turnId, workspaceRoot.trim() || '.', path);
      const reappliedSet = new Set(res.reappliedPaths);
      setTurnChangeSets((prev) =>
        prev.map((item) => {
          if (item.turnId !== turnId) return item;
          return {
            ...item,
            revertedPaths: (item.revertedPaths ?? []).filter((p) => !reappliedSet.has(p)),
          };
        }),
      );
      broadcastChangeSetSync(sid, turnId);
      onRefreshDiff?.();
    },
    [broadcastChangeSetSync, onRefreshDiff, selectedId, turnChangeSets, workspaceRoot],
  );

  const resetLiveEngineering = useCallback(() => {
    setPermissionCards([]);
    setLiveUsage({ inputTokens: 0, outputTokens: 0 });
  }, []);

  const worktreesCacheRef = useRef<{ root: string; ts: number }>({ root: '', ts: 0 });
  const refreshWorktrees = useCallback(async (force = false) => {
    const targetRoot = workspaceRoot.trim() || '.';
    if (
      !force &&
      worktreesCacheRef.current.root === targetRoot &&
      Date.now() - worktreesCacheRef.current.ts < 5000
    ) {
      return;
    }
    setWorktreeError(null);
    try {
      const items = await listGitWorktrees(targetRoot);
      worktreesCacheRef.current = { root: targetRoot, ts: Date.now() };
      setWorktrees(items.filter((w) => !w.bare));
    } catch (err) {
      setWorktreeError(err instanceof Error ? err.message : 'Failed to list worktrees');
    }
  }, [workspaceRoot]);

  const handleIsolateWorktree = useCallback(
    async (sessionTitle?: string | null) => {
      setWorktreeBusy(true);
      setWorktreeError(null);
      try {
        const created = await isolateSessionWorktree(
          workspaceRoot.trim() || '.',
          sessionTitle || selectedId || 'session',
        );
        await refreshWorktrees(true);
        onWorkspaceRootChange(created.path);
        onRefreshDiff?.();
      } catch (err) {
        setWorktreeError(err instanceof Error ? err.message : 'Failed to isolate worktree');
      } finally {
        setWorktreeBusy(false);
      }
    },
    [onRefreshDiff, onWorkspaceRootChange, refreshWorktrees, selectedId, workspaceRoot],
  );

  const handleCleanupWorktree = useCallback(
    async (wtPath: string, force = false) => {
      const primaryPath = worktrees[0]?.path || workspaceRoot.trim() || '.';
      const branch =
        worktrees.find((w) => w.path === wtPath)?.branch || wtPath.split('/').pop() || wtPath;
      setWorktreeBusy(true);
      setWorktreeError(null);
      try {
        const res = await cleanupWorktreeSafe(primaryPath, wtPath, force);
        if (!res.cleaned && !force) {
          setPendingForceCleanup({ path: wtPath, branch, reason: res.reason });
          return;
        }
        setPendingForceCleanup(null);
        await refreshWorktrees(true);
        if (workspaceRoot.trim() === wtPath) {
          onWorkspaceRootChange(primaryPath);
          onRefreshDiff?.();
        }
      } catch (err) {
        setWorktreeError(err instanceof Error ? err.message : 'Failed to remove worktree');
      } finally {
        setWorktreeBusy(false);
      }
    },
    [onRefreshDiff, onWorkspaceRootChange, refreshWorktrees, worktrees, workspaceRoot],
  );

  const refreshResources = useCallback(async () => {
    setResourceLoading(true);
    setResourceError(null);
    try {
      const snap = await fetchRuntimeResources();
      setResourceSnapshot(snap);
    } catch (err) {
      setResourceError(err instanceof Error ? err.message : 'Failed to sample runtime');
    } finally {
      setResourceLoading(false);
    }
  }, []);

  const handleEvictPools = useCallback(async () => {
    setEvictNotice(null);
    try {
      const res = await evictRuntimePools();
      setEvictNotice(`Reaped ${res.evicted} idle worker(s)`);
      await refreshResources();
    } catch (err) {
      setResourceError(err instanceof Error ? err.message : 'Failed to reap pools');
    }
  }, [refreshResources]);

  const handleCancelTurnFromMonitor = useCallback(
    async (turnId: string) => {
      await cancelLocalCliTurn(turnId);
      await refreshResources();
    },
    [refreshResources],
  );

  useEffect(() => {
    if (!inspectorOpen || inspectorTab !== 'diff') return;
    void refreshWorktrees();
  }, [inspectorOpen, inspectorTab, refreshWorktrees]);

  useEffect(() => {
    if (!inspectorOpen || inspectorTab !== 'monitor') return;
    void refreshResources();
    const timer = window.setInterval(() => {
      void refreshResources();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [inspectorOpen, inspectorTab, refreshResources]);

  return {
    permissionCards,
    turnChangeSets,
    inspectedChangeSet,
    setInspectedChangeSet,
    liveUsage,
    setLiveUsage,
    worktrees,
    worktreeBusy,
    worktreeError,
    pendingForceCleanup,
    setPendingForceCleanup,
    handleCleanupWorktree,
    resourceSnapshot,
    resourceLoading,
    resourceError,
    evictNotice,
    handlePermissionRequest,
    handlePermissionResolved,
    handleResolvePermission,
    requestLocalPermission,
    handleTurnChangeSet,
    handleRevertTurnChangeSet,
    handleReapplyTurnChangeSet,
    resetLiveEngineering,
    refreshWorktrees,
    handleIsolateWorktree,
    refreshResources,
    handleEvictPools,
    handleCancelTurnFromMonitor,
  };
}
