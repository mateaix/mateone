import { useCallback, useEffect, useRef, useState } from 'react';
import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import { runSingleEnginePrompt } from './enginePromptRunner';
import type { WorkspacePermissionMode } from './permissionModes';
import {
  INLINE_SQUAD_LAUNCH_EVENT,
  INLINE_SQUAD_PRESETS,
  assignReadyEnginesForSquad,
  type InlineSquadLaunchEventDetail,
  type InlineSquadPresetId,
  type InlineSquadRunState,
} from './inlineSquadPresets';
import type { DiscoveredLocalModel } from './workspaceTypes';

export function resolveSquadMemberPermissionMode(
  roleMode: 'default' | 'plan' | 'acceptEdits',
  sessionMode?: WorkspacePermissionMode,
): WorkspacePermissionMode {
  if (roleMode === 'plan') return 'plan';
  if (sessionMode === 'auto' || sessionMode === 'bypassPermissions') return sessionMode;
  return roleMode;
}

export function useInlineSquad(params: {
  cliHarnesses: LocalCliHarnessInfo[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  localModels: DiscoveredLocalModel[];
  workspaceRoot: string;
  isZh: boolean;
  locale: string;
  sessionPermissionMode?: WorkspacePermissionMode;
}) {
  const { cliHarnesses, cliPrefsMap, localModels, workspaceRoot, isZh, locale, sessionPermissionMode } = params;
  const [run, setRun] = useState<InlineSquadRunState | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef<string | null>(null);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRun((cur) => {
      if (!cur || cur.status !== 'running') return cur;
      return {
        ...cur,
        status: 'aborted',
        members: cur.members.map((m) =>
          m.status === 'running' || m.status === 'pending' ? { ...m, status: 'aborted' } : m,
        ),
      };
    });
  }, []);

  const dismiss = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    runIdRef.current = null;
    setRun(null);
  }, []);

  const launch = useCallback(
    async (presetId: InlineSquadPresetId, goal: string) => {
      const cleanGoal = goal.trim();
      if (!cleanGoal) return;
      const preset =
        INLINE_SQUAD_PRESETS.find((p) => p.id === presetId) ?? INLINE_SQUAD_PRESETS[0];

      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      const runId = `squad_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      runIdRef.current = runId;
      const startedAt = Date.now();

      const assignments = assignReadyEnginesForSquad(
        preset.roles.length,
        cliHarnesses,
        cliPrefsMap,
        localModels,
      );

      setRun({
        runId,
        presetId: preset.id,
        presetTitle: isZh ? preset.titleZh : preset.titleEn,
        goal: cleanGoal,
        status: 'running',
        startedAt,
        members: preset.roles.map((role, idx) => ({
          id: role.id,
          roleTitle: isZh ? role.titleZh : role.titleEn,
          roleDesc: isZh ? role.descZh : role.descEn,
          engineLabel: assignments[idx]?.engineLabel ?? 'CLI',
          preferredHarness: assignments[idx]?.preferredHarness ?? 'codex',
          status: 'running',
          buffer: '',
          toolCount: 0,
        })),
      });

      const results = await Promise.allSettled(
        preset.roles.map(async (role, idx) => {
          const assignment = assignments[idx];
          const memberStart = performance.now();
          const useLocalOnly = assignment?.preferredHarness === '__local_model__';
          try {
            const res = await runSingleEnginePrompt({
              preferredHarness: useLocalOnly ? '__none__' : assignment.preferredHarness,
              preferredModel: assignment.preferredModel ?? undefined,
              cwd: workspaceRoot.trim() || '.',
              permissionMode: resolveSquadMemberPermissionMode(role.permissionMode, sessionPermissionMode),
              systemPrompt: role.systemPrompt,
              userPrompt: cleanGoal,
              cliHarnesses: useLocalOnly ? [] : cliHarnesses,
              cliPrefsMap,
              localModels,
              isZh,
              locale,
              signal: ac.signal,
              onDelta: (delta) => {
                if (runIdRef.current !== runId) return;
                setRun((cur) => {
                  if (!cur || cur.runId !== runId) return cur;
                  return {
                    ...cur,
                    members: cur.members.map((m) =>
                      m.id === role.id ? { ...m, buffer: `${m.buffer}${delta}` } : m,
                    ),
                  };
                });
              },
              onToolActivity: () => {
                if (runIdRef.current !== runId) return;
                setRun((cur) => {
                  if (!cur || cur.runId !== runId) return cur;
                  return {
                    ...cur,
                    members: cur.members.map((m) =>
                      m.id === role.id ? { ...m, toolCount: m.toolCount + 1 } : m,
                    ),
                  };
                });
              },
            });
            const elapsedMs = Math.round(performance.now() - memberStart);
            if (runIdRef.current !== runId) return;
            setRun((cur) => {
              if (!cur || cur.runId !== runId) return cur;
              return {
                ...cur,
                members: cur.members.map((m) =>
                  m.id === role.id
                    ? {
                        ...m,
                        status: 'done',
                        buffer: m.buffer.trim() ? m.buffer : res.text,
                        elapsedMs,
                      }
                    : m,
                ),
              };
            });
          } catch (err) {
            const elapsedMs = Math.round(performance.now() - memberStart);
            if (runIdRef.current !== runId) return;
            const aborted = ac.signal.aborted;
            setRun((cur) => {
              if (!cur || cur.runId !== runId) return cur;
              return {
                ...cur,
                members: cur.members.map((m) =>
                  m.id === role.id
                    ? {
                        ...m,
                        status: aborted ? 'aborted' : 'error',
                        error: aborted
                          ? undefined
                          : err instanceof Error
                            ? err.message
                            : String(err),
                        elapsedMs,
                      }
                    : m,
                ),
              };
            });
            throw err;
          }
        }),
      );

      if (runIdRef.current !== runId) return;
      const anySuccess = results.some((r) => r.status === 'fulfilled');
      const finalStatus = ac.signal.aborted ? 'aborted' : anySuccess ? 'done' : 'error';
      setRun((cur) => (cur && cur.runId === runId ? { ...cur, status: finalStatus } : cur));
    },
    [cliHarnesses, cliPrefsMap, localModels, workspaceRoot, isZh, locale, sessionPermissionMode],
  );

  useEffect(() => {
    const onLaunch = (ev: Event) => {
      const detail = (ev as CustomEvent<InlineSquadLaunchEventDetail>).detail;
      if (detail?.presetId && detail?.goal) {
        void launch(detail.presetId, detail.goal);
      }
    };
    window.addEventListener(INLINE_SQUAD_LAUNCH_EVENT, onLaunch);
    return () => window.removeEventListener(INLINE_SQUAD_LAUNCH_EVENT, onLaunch);
  }, [launch]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  return { run, launch, cancel, dismiss };
}
