import { useCallback, useEffect, useState } from 'react';
import type { UiSelectOption } from '../../components/ui';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import type { AccountWalletView } from '../models/types';
import {
  adoptConsensusVerdictPure,
  runConsensusDebatePure,
} from './consensusDebate';
import {
  adoptArenaWinnerPure,
  executeDualArenaDispatchPure,
  retryArenaSlotsPure,
  type CliToolCallEvent,
  type CliToolResultEvent,
  type DualArenaSlotSpec,
} from './workspaceTurnExecutor';
import { peekPendingCompanionPk } from '../bots/CompanionPkPickerPopover';
import type {
  ArenaState,
  CustomProviderOption,
  LiveToolItem,
  ResolvedRoute,
  SessionDetailView,
  SessionMessage,
} from './workspaceTypes';

export interface UseWorkspaceArenaParams {
  modelSelection: string;
  modelSourceOptions: UiSelectOption[];
  describeSelectionLabel: (sel: string) => string;
  activeHarness: string;
  cliPermissionMode: 'default' | 'plan' | 'acceptEdits';
  workspaceRoot: string;
  providers: CustomProviderOption[];
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  resolveRouteForSelection: (sel: string) => ResolvedRoute;
  resolveEffectiveCliCredentialMode: (cliKind: string) => 'native' | 'bridge';
  locale?: string;
  isZh?: boolean;
  priorMessages: SessionMessage[];
  abortRef: React.MutableRefObject<AbortController | null>;
  setStreaming: (v: boolean) => void;
  resetStreamingState: () => void;
  upsertToolCall: (list: LiveToolItem[], ev: CliToolCallEvent) => LiveToolItem[];
  completeToolCall: (list: LiveToolItem[], ev: CliToolResultEvent) => LiveToolItem[];
  fetchSessionDetail: (id: string) => Promise<SessionDetailView>;
  applySessionDetail: (d: SessionDetailView) => void;
  setOptimisticUserText: (val: string | null) => void;
  loadDetail: (id: string) => Promise<void>;
  setWallet: (w: AccountWalletView) => void;
  onSessionsMutated?: () => void;
}

export function useWorkspaceArena(params: UseWorkspaceArenaParams) {
  const {
    modelSelection,
    modelSourceOptions,
    describeSelectionLabel,
    activeHarness,
    cliPermissionMode,
    workspaceRoot,
    providers,
    cliPrefsMap,
    resolveRouteForSelection,
    resolveEffectiveCliCredentialMode,
    locale,
    isZh,
    priorMessages,
    abortRef,
    setStreaming,
    resetStreamingState,
    upsertToolCall,
    completeToolCall,
    fetchSessionDetail,
    applySessionDetail,
    setOptimisticUserText,
    loadDetail,
    setWallet,
    onSessionsMutated,
  } = params;

  const [compareMode, setCompareMode] = useState(() => Boolean(peekPendingCompanionPk()));
  const [debateMode, setDebateMode] = useState(false);
  const [compareSelection, setCompareSelection] = useState('auto');
  const [judgeSelection, setJudgeSelection] = useState('same-as-left');
  const [arenaState, setArenaState] = useState<ArenaState<LiveToolItem> | null>(null);

  useEffect(() => {
    if (!compareMode) return;
    if (
      compareSelection === modelSelection ||
      !modelSourceOptions.some((o) => o.value === compareSelection)
    ) {
      const alt = modelSourceOptions.find(
        (o) => o.value !== modelSelection && o.value !== 'auto' && o.value !== 'none',
      );
      if (alt) setCompareSelection(alt.value);
    }
  }, [compareMode, compareSelection, modelSelection, modelSourceOptions]);

  const togglePkMode = useCallback(() => {
    if (compareMode && !debateMode) {
      setCompareMode(false);
      return;
    }
    setCompareMode(true);
    setDebateMode(false);
  }, [compareMode, debateMode]);

  const toggleDebateMode = useCallback(() => {
    if (compareMode && debateMode) {
      setCompareMode(false);
      setDebateMode(false);
      return;
    }
    setCompareMode(true);
    setDebateMode(true);
  }, [compareMode, debateMode]);

  const resetArena = useCallback(() => {
    setArenaState(null);
    if (!peekPendingCompanionPk()) {
      setCompareMode(false);
    }
    setDebateMode(false);
  }, []);

  const handleAdoptArenaWinner = useCallback(
    async (side: 'left' | 'right') => {
      if (!arenaState) return;
      await adoptArenaWinnerPure({
        arenaState,
        side,
        activeHarness,
        setArenaState,
        loadDetail,
        setWallet,
        onSessionsMutated,
      });
    },
    [arenaState, activeHarness, loadDetail, setWallet, onSessionsMutated],
  );

  const handleAdoptConsensus = useCallback(async () => {
    if (!arenaState) return;
    await adoptConsensusVerdictPure({
      arenaState,
      activeHarness,
      locale,
      isZh,
      setArenaState,
      loadDetail,
      setWallet,
      onSessionsMutated,
    });
  }, [arenaState, activeHarness, locale, isZh, loadDetail, setWallet, onSessionsMutated]);

  const handleRetryArenaSlots = useCallback(
    async (sides: Array<'left' | 'right'>) => {
      if (!arenaState || sides.length === 0) return;
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);
      try {
        await retryArenaSlotsPure<LiveToolItem>({
          snapshot: arenaState,
          sides,
          priorMessages,
          signal: controller.signal,
          resolveRoute: resolveRouteForSelection,
          cliPrefsMap,
          resolveEffectiveCliCredentialMode,
          cliPermissionMode,
          workspaceRoot,
          activeHarness,
          providers,
          locale,
          isZh,
          upsertTool: upsertToolCall,
          completeTool: completeToolCall,
          setArenaState,
        });
      } finally {
        abortRef.current = null;
        resetStreamingState();
      }
    },
    [
      arenaState,
      abortRef,
      setStreaming,
      priorMessages,
      resolveRouteForSelection,
      cliPrefsMap,
      resolveEffectiveCliCredentialMode,
      cliPermissionMode,
      workspaceRoot,
      activeHarness,
      providers,
      locale,
      isZh,
      upsertToolCall,
      completeToolCall,
      resetStreamingState,
    ],
  );

  const handleStartDebate = useCallback(
    async (overrideSnapshot?: ArenaState<LiveToolItem>, overrideJudgeSel?: string) => {
      const snap = overrideSnapshot ?? arenaState;
      if (!snap || !snap.left.buffer.trim() || !snap.right.buffer.trim()) return;
      const jSel = overrideJudgeSel ?? judgeSelection;
      const jLabel =
        jSel === 'same-as-left' || !jSel ? snap.left.label : describeSelectionLabel(jSel);
      const controller = new AbortController();
      const manageStreaming = !overrideSnapshot;
      if (manageStreaming) {
        abortRef.current = controller;
        setStreaming(true);
      }
      try {
        await runConsensusDebatePure<LiveToolItem>({
          snapshot: snap,
          judgeSelection: jSel,
          judgeLabel: jLabel,
          signal: manageStreaming ? controller.signal : (abortRef.current?.signal ?? controller.signal),
          resolveRoute: resolveRouteForSelection,
          cliPrefsMap,
          resolveEffectiveCliCredentialMode,
          cliPermissionMode,
          workspaceRoot,
          activeHarness,
          providers,
          locale,
          isZh,
          setArenaState,
        });
      } finally {
        if (manageStreaming) {
          abortRef.current = null;
          resetStreamingState();
        }
      }
    },
    [
      arenaState,
      judgeSelection,
      describeSelectionLabel,
      abortRef,
      setStreaming,
      resolveRouteForSelection,
      cliPrefsMap,
      resolveEffectiveCliCredentialMode,
      cliPermissionMode,
      workspaceRoot,
      activeHarness,
      providers,
      locale,
      isZh,
      resetStreamingState,
    ],
  );

  const dispatchDualOrDebate = useCallback(
    async (dispatchParams: {
      targetSessionId: string;
      displayPrompt: string;
      composedPrompt: string;
      signal: AbortSignal;
      leftSpec: DualArenaSlotSpec;
      rightSpec: DualArenaSlotSpec;
    }) => {
      const { targetSessionId, displayPrompt, composedPrompt, signal, leftSpec, rightSpec } =
        dispatchParams;
      const mode: 'pk' | 'debate' = debateMode ? 'debate' : 'pk';
      const finalized = await executeDualArenaDispatchPure<LiveToolItem>({
        targetSessionId,
        activeHarness,
        displayPrompt,
        composedPrompt,
        mode,
        priorMessages,
        signal,
        leftSpec,
        rightSpec,
        resolveRoute: resolveRouteForSelection,
        cliPrefsMap,
        resolveEffectiveCliCredentialMode,
        cliPermissionMode,
        workspaceRoot,
        providers,
        locale,
        isZh,
        upsertTool: upsertToolCall,
        completeTool: completeToolCall,
        fetchSessionDetail,
        applySessionDetail,
        setOptimisticUserText,
        setArenaState,
        setWallet,
      });

      if (
        debateMode &&
        !signal.aborted &&
        finalized.left.buffer.trim() &&
        finalized.right.buffer.trim()
      ) {
        const jSel = judgeSelection;
        const jLabel =
          jSel === 'same-as-left' || !jSel
            ? finalized.left.label
            : describeSelectionLabel(jSel);
        await runConsensusDebatePure<LiveToolItem>({
          snapshot: finalized,
          judgeSelection: jSel,
          judgeLabel: jLabel,
          signal,
          resolveRoute: resolveRouteForSelection,
          cliPrefsMap,
          resolveEffectiveCliCredentialMode,
          cliPermissionMode,
          workspaceRoot,
          activeHarness,
          providers,
          locale,
          isZh,
          setArenaState,
        });
      }
    },
    [
      debateMode,
      judgeSelection,
      describeSelectionLabel,
      activeHarness,
      priorMessages,
      resolveRouteForSelection,
      cliPrefsMap,
      resolveEffectiveCliCredentialMode,
      cliPermissionMode,
      workspaceRoot,
      providers,
      locale,
      isZh,
      upsertToolCall,
      completeToolCall,
      fetchSessionDetail,
      applySessionDetail,
      setOptimisticUserText,
      setWallet,
    ],
  );

  return {
    compareMode,
    setCompareMode,
    debateMode,
    setDebateMode,
    compareSelection,
    setCompareSelection,
    judgeSelection,
    setJudgeSelection,
    arenaState,
    setArenaState,
    togglePkMode,
    toggleDebateMode,
    resetArena,
    handleAdoptArenaWinner,
    handleAdoptConsensus,
    handleRetryArenaSlots,
    handleStartDebate,
    dispatchDualOrDebate,
  };
}
