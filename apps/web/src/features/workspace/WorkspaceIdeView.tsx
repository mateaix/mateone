import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { WorkspacePermissionMode } from './permissionModes';
import { ENTERPRISE_EVENT_NAME, type EnterpriseRealtimeEvent } from '../../lib/enterpriseEventStream';
import { apiRequest } from '../../lib/api';
import { copyTextToClipboard } from '../../lib/clipboard';
import { CONNECTION_CHANGED_EVENT, getConnectionConfig } from '../../lib/connection';
import { installDesktopDragDropListener } from '../../lib/desktopDragDrop';
import { openAttachedFileInCodeReader, openDroppedPathsInCodeReader, openHtml5FilesInCodeReader } from '../../lib/desktopOpenFiles';
import { cancelLocalCliTurn, discoverLocalModelsDualPlane, fetchWorkspaceTree, prewarmCodexAppServer, probeLocalServices, type LocalCliHarnessInfo } from '../../lib/localRuntime';
import { markSessionUnread, shouldMarkSessionUnreadOnFinish } from '../../components/sidebarUnread';
import { memoryApi, buildScopedMemoryContextBlock } from '../../lib/localMemoryStore';
import {
  buildMemoryRetrieveInput,
  extractInjectedMemoryIds,
  formatScopedMemoryMarkdown,
  recordTurnMemoryFeedback,
  selectScopedMemoryHits,
} from '../../lib/memoryTurnLoop';
import { shouldUseLocalWorkspaceStore } from '../../lib/localWorkspaceStore';
import { useI18n } from '../../i18n';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import type { UiSelectOption } from '../../components/ui';
import { CLI_PREFS_EVENT, MODELS_PREFS_EVENT, PREF_HIDDEN_KEY, readJsonMap, readLocalCliPrefs, type LocalCliPeerPref } from '../models/modelPrefs';
import { parseModelsJsonArray, type AccountWalletView, type ManagedCloudModelView } from '../models/types';
import { type AttachedContextChip, type BotSummary, type MemorySummary, type SkillSummary } from './composerPalette';
import { normalizeBotProfile } from '../bots/companionTypes';
import { bindCompanionTurnSession, findCompanionForSession } from '../bots/companionHistory';
import { buildSkillAndMcpSystemPrompt, mergeSystemPrompts } from './skillMcpContext';
import { useSkillMcpPalette } from './useSkillMcpPalette';
import {
  getSessionContextReset,
  handleContextResetCommand,
  sliceMessagesAfterReset,
} from '../bots/companionUxStore';
import { extractLatestClarificationCard } from './askUserQuestionParser';
import { classifyTurnEnd, createTurnStopRegistry } from './turnEndClassifier';
import { buildCompanionRouteLabelsMap, resolveActiveCompanions, resolveCompanionExecution, stripCompanionXmlTags } from './companionExecution';
import { WorkspaceCollabOverlays, useWorkspaceCollabPanels } from './WorkspaceCollabOverlays';
const SessionHandoffModal = lazy(() =>
  import('./SessionHandoffModal').then((m) => ({ default: m.SessionHandoffModal })),
);
import { WorkspaceTrustModal } from './WorkspaceTrustModal';
import { useWorkspaceNotifications } from './useWorkspaceNotifications';
import { useWorkspaceTrustGate } from './useWorkspaceTrustGate';
import { CompanionChatBanner } from './CompanionChatBanner';
const RewindConfirmModal = lazy(() =>
  import('./RewindConfirmModal').then((m) => ({ default: m.RewindConfirmModal })),
);
import { WorkspaceComposer } from './WorkspaceComposer';
import { WorkspaceErrorBanner } from './WorkspaceErrorBanner';
import { WorkspaceHeaderBar, WorkspaceWelcomeHero } from './WorkspaceHeaderBar';
import { EmptySessionDetailView, resolveWorkspacePaneMode } from './EmptySessionDetailView';
const WorkspaceInspectorDrawer = lazy(() =>
  import('./WorkspaceInspectorDrawer').then((m) => ({ default: m.WorkspaceInspectorDrawer })),
);
import { LiveToolTimeline } from './WorkspaceMessageComponents';
import { WorkspaceMessageStream } from './WorkspaceMessageStream';
import { computeSessionTelemetry } from './sessionTelemetry';
import {
  isLoopbackBaseUrl,
  isMagpieModel,
  readCustomLocalEndpoints,
  resolveMagpieExecutionTarget,
  shouldFallbackMagpieCliToBridge,
} from '../models/magpieSource';
import { buildDetectedCliModelMap } from './usageDisplay';
import { useSessionBranching } from './sessionBranching';
import {
  createSuggestionDraftTracker,
  invalidateActiveSuggestion,
  mergeSuggestionIntoDraft,
  type SuggestionDraftTracker,
} from './suggestionDraftMerge';
import { useReasoningEffort } from './ComposerEffortControl';
import { PendingQueuePanel } from './PendingQueuePanel';
import { TurnPermissionCard } from './TurnPermissionCard';
import { useInlineSetupCards } from './useInlineSetupCards';
import { InlineSquadCard } from './InlineSquadCard';
import { useInlineSquad } from './useInlineSquad';
import {
  clearSessionInterrupted,
  markSessionInterrupted,
  useStreamBuffer,
  type SessionStreamHandle,
} from './useStreamBuffer';
import { resolvePreDispatchStopRecovery } from './preDispatchStopRecovery';
import { migrateSessionQueueBucket, planQueuedTurnEdit, useTurnQueue } from './useTurnQueue';
import { useWorkspaceEngineering } from './useWorkspaceEngineering';
import { resolveLiveWorkspaceRoot, useWorkspaceInspector } from './useWorkspaceInspector';
import { extractProjectWorktreeInfo } from '../projects/projectsStore';
import { useWorkspaceArena } from './useWorkspaceArena';
import { useWorkspacePaletteActions } from './useWorkspacePaletteActions';
import {
  resolveInspectorCloseStep,
  useWorkspaceShortcuts,
} from './useWorkspaceShortcuts';
import { resolveFailoverRetryTarget } from './quotaFailover';
const GoalDialog = lazy(() =>
  import('./GoalDialog').then((m) => ({ default: m.GoalDialog })),
);
import { GoalIndicator } from './GoalIndicator';
const WorkflowRunnerModal = lazy(() =>
  import('../workflow/WorkflowRunnerModal').then((m) => ({ default: m.WorkflowRunnerModal })),
);
import { parseWorkflowSlashCommand } from '../workflow/workflowApi';
const DatabaseConnectorDrawer = lazy(() =>
  import('../database/DatabaseConnectorDrawer').then((m) => ({
    default: m.DatabaseConnectorDrawer,
  })),
);
import { OPEN_DB_DRAWER_EVENT, parseDbSlashCommand } from '../database/dbApi';
import {
  CLI_HARNESSES_CACHE_KEY,
  claimTurnForAutoResume,
  clearInFlightTurn,
  dismissAllResumableTurns,
  dismissResumableTurn,
  isTransientStreamDisconnectError,
  listResumableInFlightTurns,
  peekAutoResumeCandidate,
  recordInFlightTurn,
  releaseBootAutoResumeClaim,
  scheduleIdleTask,
  updateInFlightTurnCheckpoint,
  waitForLocalRuntimeHealth,
} from './inFlightTurnJournal';
import {
  buildGoalInactiveNote,
  parseGoalSlashCommand,
  shouldPrependGoalInactiveNote,
} from './goalProtocol';
import { useSessionGoal } from './useSessionGoal';
import {
  GOAL_RUNTIME_CHANGED_EVENT,
  getTrackedSessionGoals,
} from './goalRuntimeManager';
import { getCompactionStormTracker } from './compactionStormGuard';
import { publishGoalSessionIntervention } from './goalInterventionBus';
import { trackStop, useStopPending } from './pendingStopTracker';
import { shouldAutoRetryOnModelSwitch } from './modelSwitchRecovery';
import { resolveComposerRuntimeStatus } from './composerRuntimeStatus';
import {
  buildModelSourceOptions,
  reconcileLocalModelSelectionPure,
  resolveAttachedContextPure,
  resolveRouteForSelectionPure,
} from './workspaceRouting';
import {
  executeCliTurnAndPersist,
  executeCloudTurnAndPersist,
  executeCustomBridgeTurnAndPersist,
  executeLocalModelTurnAndPersist,
  persistUserTurnUpfront,
} from './workspaceTurnExecutor';
import {
  getStoredWorkspaceRoot,
  buildSuggestionSets,
  completeToolCall,
  deriveSessionTitle,
  findLastCompanionName,
  isModelSelectionStorageKey,
  readCachedModelLabel,
  clearDraftStorage,
  readDraftStorage,
  readModelSelectionStorage,
  readSavedHarness,
  readSavedPermissionMode,
  upsertToolCall,
  writeCachedModelLabel,
  writeDraftStorage,
  writeModelSelectionStorage,
  writeSavedHarness,
  writeSavedPermissionMode,
  type CatalogSummary,
  type CustomProviderOption,
  type DiscoveredLocalModel,
  type FileEntry,
  type LiveToolItem,
  type SessionDetailView,
  type SessionMessage,
  type SessionView,
} from './workspaceTypes';

export function WorkspaceIdeView({
  initialSessionId = null,
  newChatNonce = 0,
  prefillDraft = null,
  onPrefillDraftConsumed,
  sessionsRefreshKey = 0,
  onSessionsMutated,
  desktopSidebarCollapsed = false,
  onToggleDesktopSidebar,
  onOpenMobileMenu,
  selectedCompanion = null,
  onClearCompanion,
  onStartCompanionChat,
  onOpenSession,
  onNavigateSection,
  onOpenBotSettings,
  onSessionChange,
}: {
  initialSessionId?: string | null;
  newChatNonce?: number;
  prefillDraft?: { text: string; nonce: number } | null;
  onPrefillDraftConsumed?: () => void;
  sessionsRefreshKey?: number;
  onSessionsMutated?: () => void;
  desktopSidebarCollapsed?: boolean;
  onToggleDesktopSidebar?: () => void;
  onOpenMobileMenu?: () => void;
  selectedCompanion?: SidebarBotSummary | null;
  onClearCompanion?: () => void;
  onStartCompanionChat?: (bot: SidebarBotSummary) => void;
  onOpenSession?: (sessionId: string) => void;
  onNavigateSection?: (section: 'models' | 'settings') => void;
  onOpenBotSettings?: (botId: string) => void;
  onSessionChange?: (sessionId: string | null) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';

  // Layout panels
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [dropZone, setDropZone] = useState<'preview' | 'attach'>('preview');
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [suggestionBatch, setSuggestionBatch] = useState(0);

  // Session & model state
  const [selectedId, setSelectedId] = useState<string | null>(initialSessionId);
  const [detail, setDetail] = useState<SessionDetailView | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionLoadError, setSessionLoadError] = useState<string | null>(null);
  const [deletingEmptySession, setDeletingEmptySession] = useState(false);
  const [providers, setProviders] = useState<CustomProviderOption[]>([]);
  const [localModels, setLocalModels] = useState<DiscoveredLocalModel[]>([]);
  const [cloudModels, setCloudModels] = useState<ManagedCloudModelView[]>([]);
  const [wallet, setWallet] = useState<AccountWalletView | null>(null);
  const [cliHarnesses, setCliHarnesses] = useState<LocalCliHarnessInfo[]>(() => {
    try {
      const raw = window.localStorage.getItem(CLI_HARNESSES_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) return parsed as LocalCliHarnessInfo[];
      }
    } catch {
      // ignore corrupted cache
    }
    return [];
  });
  const [modelsBootReady, setModelsBootReady] = useState(false);
  const [tier2BootReady, setTier2BootReady] = useState(false);
  const [autoResumeNotice, setAutoResumeNotice] = useState<string | null>(null);
  const [resumableBannerTick, setResumableBannerTick] = useState(0);
  const isAppUnloadingRef = useRef(false);
  const turnStopRegistryRef = useRef(createTurnStopRegistry());
  const activeTurnMetaRef = useRef<
    Map<string, { prompt: string; sessionTitle?: string; latestProgress?: string }>
  >(new Map());

  useEffect(() => {
    const onUnload = () => {
      isAppUnloadingRef.current = true;
      for (const [sid, meta] of activeTurnMetaRef.current.entries()) {
        updateInFlightTurnCheckpoint(sid, {
          sessionTitle: meta.sessionTitle,
          partialProgressSummary: meta.latestProgress,
          interruptedReason: 'app_restart',
        });
      }
    };
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
    };
  }, []);
  const tier2LoadedRef = useRef(false);
  const workspaceTreeLoadedForRef = useRef<string | null>(null);
  const [hiddenModelMap, setHiddenModelMap] = useState<Record<string, boolean>>(() =>
    readJsonMap<Record<string, boolean>>(PREF_HIDDEN_KEY, {}),
  );
  const [cliPrefsMap, setCliPrefsMap] = useState<Record<string, LocalCliPeerPref>>(() =>
    readLocalCliPrefs(),
  );

  useEffect(() => {
    const syncPrefs = (ev?: Event) => {
      if (typeof StorageEvent !== 'undefined' && ev instanceof StorageEvent) {
        if (isModelSelectionStorageKey(ev.key) && !selectedIdRef.current) {
          setModelSelection(readModelSelectionStorage(null));
          return;
        }
        if (ev.key && ev.key !== PREF_HIDDEN_KEY && !ev.key.startsWith('mateone.cli')) {
          return;
        }
      }
      setHiddenModelMap(readJsonMap<Record<string, boolean>>(PREF_HIDDEN_KEY, {}));
      setCliPrefsMap(readLocalCliPrefs());
    };
    window.addEventListener(MODELS_PREFS_EVENT, syncPrefs);
    window.addEventListener(CLI_PREFS_EVENT, syncPrefs);
    window.addEventListener('storage', syncPrefs);
    return () => {
      window.removeEventListener(MODELS_PREFS_EVENT, syncPrefs);
      window.removeEventListener(CLI_PREFS_EVENT, syncPrefs);
      window.removeEventListener('storage', syncPrefs);
    };
  }, []);

  // Composer & execution preferences (persisted in localStorage across refresh & new chats)
  const [activeHarness, setActiveHarness] = useState(() => readSavedHarness());
  const [modelSelection, setModelSelection] = useState(() =>
    readModelSelectionStorage(initialSessionId),
  );
  const [cliPermissionMode, setCliPermissionMode] = useState<WorkspacePermissionMode>(
    () => readSavedPermissionMode(),
  );
  const [cliCredentialMode, setCliCredentialMode] = useState<'native' | 'bridge'>('native');
  const [handoffModalOpen, setHandoffModalOpen] = useState(false);
  const [workflowRunnerOpen, setWorkflowRunnerOpen] = useState(false);
  const [dbDrawerOpen, setDbDrawerOpen] = useState(false);
  const [dbDrawerTab, setDbDrawerTab] = useState<'connections' | 'console' | 'inspect' | 'audit'>('connections');
  const [dbDrawerConnId, setDbDrawerConnId] = useState<string | undefined>(undefined);
  const [dbDrawerInitialSql, setDbDrawerInitialSql] = useState<string | undefined>(undefined);

  useEffect(() => {
    const onOpenDb = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          tab?: 'connections' | 'console' | 'inspect' | 'audit';
          connectionId?: string;
          initialSql?: string;
        }>
      ).detail;
      if (detail?.tab) setDbDrawerTab(detail.tab);
      if (detail?.connectionId) setDbDrawerConnId(detail.connectionId);
      setDbDrawerInitialSql(detail?.initialSql);
      setDbDrawerOpen(true);
    };
    window.addEventListener(OPEN_DB_DRAWER_EVENT, onOpenDb);
    return () => window.removeEventListener(OPEN_DB_DRAWER_EVENT, onOpenDb);
  }, []);
  const [workflowRunnerQuery, setWorkflowRunnerQuery] = useState<string | undefined>(undefined);

  useEffect(() => {
    writeSavedHarness(activeHarness);
  }, [activeHarness]);

  useEffect(() => {
    writeSavedPermissionMode(cliPermissionMode);
  }, [cliPermissionMode]);

  const resolveEffectiveCliCredentialMode = useCallback(
    (cliKind: string): 'native' | 'bridge' => {
      const explicit = cliPrefsMap[cliKind]?.credentialMode;
      if (explicit === 'native' || explicit === 'bridge') {
        return explicit;
      }
      const matched = cliHarnesses.find((h) => h.kind === cliKind);
      if (matched && !matched.loggedIn) {
        return 'bridge';
      }
      return 'native';
    },
    [cliHarnesses, cliPrefsMap],
  );

  useEffect(() => {
    if (modelSelection.startsWith('cli::')) {
      const cliKind = modelSelection.slice('cli::'.length);
      setCliCredentialMode(resolveEffectiveCliCredentialMode(cliKind));
    }
  }, [modelSelection, resolveEffectiveCliCredentialMode]);
  const resetArenaRef = useRef<() => void>(() => {});
  const clearArenaOnlyRef = useRef<() => void>(() => {});
  const [workspaceRoot, setWorkspaceRoot] = useState(getStoredWorkspaceRoot);
  const [showCwdEditor, setShowCwdEditor] = useState(false);
  const [showCliOptions, setShowCliOptions] = useState(false);
  const [draft, setDraft] = useState(() => readDraftStorage(initialSessionId));
  const [caretPos, setCaretPos] = useState(0);
  const [quotedText, setQuotedText] = useState<string | null>(null);
  const [attachedChips, setAttachedChips] = useState<AttachedContextChip[]>([]);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [bots, setBots] = useState<BotSummary[]>([]);
  const [memories, setMemories] = useState<MemorySummary[]>([]);
  const [paletteFiles, setPaletteFiles] = useState<FileEntry[]>([]);
  const focusComposerNow = useCallback(() => { setTimeout(() => textareaRef.current?.focus(), 0); }, []);
  const skillMcp = useSkillMcpPalette({ skills, setAttachedChips, focusComposer: focusComposerNow });
  const inlineSquad = useInlineSquad({
    cliHarnesses,
    cliPrefsMap,
    localModels,
    workspaceRoot,
    isZh,
    locale,
    sessionPermissionMode: cliPermissionMode,
  });
  const dismissInlineSquadRef = useRef<() => void>(() => {});
  dismissInlineSquadRef.current = inlineSquad.dismiss;
  const [copiedLoginCmd, setCopiedLoginCmd] = useState(false);

  const {
    streaming,
    stopping,
    streamingCompanionName,
    optimisticUserText,
    streamBuffer,
    cliThinking,
    cliTools, cliProcessNotes,
    streamStatus,
    streamElapsedSec,
    chatError,
    beginSessionStream,
    stopSessionStream,
    setSessionError,
    clearPendingNewSessionView,
  } = useStreamBuffer(selectedId);

  const arenaAbortRef = useRef<AbortController | null>(null); const activeCliTurnIdRef = useRef<string | null>(null);
  const arenaHandleRef = useRef<SessionStreamHandle | null>(null); const externalCliSessionRef = useRef<Record<string, string>>({});
  const sessionStopKey = `turn:${selectedId ?? '__new__'}`;
  const stopPendingForSession = useStopPending(sessionStopKey, streaming);
  const effectiveStopping = stopping || stopPendingForSession;
  const [goalRuntimeTick, setGoalRuntimeTick] = useState(0);
  useEffect(() => {
    const bump = () => setGoalRuntimeTick((n) => n + 1);
    window.addEventListener(GOAL_RUNTIME_CHANGED_EVENT, bump);
    return () => window.removeEventListener(GOAL_RUNTIME_CHANGED_EVENT, bump);
  }, []);
  const lastTurnChipsRef = useRef<AttachedContextChip[]>([]); const skipNextDetailLoadRef = useRef(false);
  const selectedIdRef = useRef<string | null>(selectedId); selectedIdRef.current = selectedId;
  const composerSnapshotRef = useRef<{
    draft: string;
    attachedChips: AttachedContextChip[];
    quotedText: string | null;
  }>({ draft, attachedChips, quotedText });
  composerSnapshotRef.current = { draft, attachedChips, quotedText };
  const onSessionChangeRef = useRef(onSessionChange); onSessionChangeRef.current = onSessionChange;
  const setSessionErrorRef = useRef(setSessionError); setSessionErrorRef.current = setSessionError;
  const lastWsSyncedSidRef = useRef<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const userPinnedBottomRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const triggerActiveRef = useRef(false);
  const closeInspectorActionRef = useRef<() => void>(() => setInspectorOpen(false));
  useWorkspaceShortcuts({
    streaming,
    stopping: effectiveStopping,
    inspectorOpen,
    triggerActiveRef,
    onToggleInspector: () => setInspectorOpen((v) => !v),
    onCloseInspector: () => closeInspectorActionRef.current(),
    onStopStream: () => {
      trackStop(sessionStopKey);
      if (selectedId) {
        turnStopRegistryRef.current.noteStop(selectedId, 'escape');
        clearInFlightTurn(selectedId);
        setResumableBannerTick((n) => n + 1);
      }
      sessionGoal.onUserStop();
      stopSessionStream(selectedId, (tid) => void cancelLocalCliTurn(tid));
      arenaAbortRef.current?.abort();
    },
  });

  // Right Inspector state
  const [hasInspectedChangeSet, setHasInspectedChangeSet] = useState(false);
  const {
    inspectorTab,
    setInspectorTab,
    fileFilter,
    setFileFilter,
    selectedFile,
    clearSelectedFile,
    filesError,
    gitContext,
    diffStaged,
    setDiffStaged,
    diffResult,
    diffError,
    execPlane,
    setExecPlane,
    termCmd,
    setTermCmd,
    termRunning,
    termOutput,
    termError,
    loadFiles,
    loadGitDiff,
    handleOpenFile,
    refreshFilesAndSelected,
    handleRunCommand,
    filteredFiles,
  } = useWorkspaceInspector(workspaceRoot, inspectorOpen, {
    hasInspectedChangeSet,
    onOpenInspector: () => setInspectorOpen(true),
    onWorkspaceRootResolved: setWorkspaceRoot,
    onAttachFilePath: (p) =>
      setAttachedChips((prev) => (prev.some((c) => c.path === p && c.type === 'file') ? prev : [...prev, { key: `file:${p}`, type: 'file', label: p, path: p }])),
  });

  const eng = useWorkspaceEngineering({
    selectedId,
    workspaceRoot,
    onWorkspaceRootChange: setWorkspaceRoot,
    inspectorOpen,
    inspectorTab,
    onRefreshDiff: () => { void loadGitDiff(diffStaged); void refreshFilesAndSelected(); }, streaming, t,
  });

  useEffect(() => {
    setHasInspectedChangeSet(Boolean(eng.inspectedChangeSet));
  }, [eng.inspectedChangeSet]);

  closeInspectorActionRef.current = () => {
    const step = resolveInspectorCloseStep({
      inspectorTab,
      hasSelectedFile: Boolean(selectedFile),
      hasInspectedChangeSet: Boolean(eng.inspectedChangeSet),
    });
    if (step === 'close-file') {
      clearSelectedFile();
    } else if (step === 'clear-changeset') {
      setHasInspectedChangeSet(false);
      eng.setInspectedChangeSet(null);
    } else {
      setInspectorOpen(false);
    }
  };

  const resetToFreshChat = useCallback(() => {
    clearPendingNewSessionView();
    selectedIdRef.current = null;
    setSelectedId(null);
    setDetail(null);
    setDraft(readDraftStorage(null));
    setQuotedText(null);
    setAttachedChips([]);
    resetArenaRef.current();
    dismissInlineSquadRef.current();
    setInlineSetupCards([]);
    setShowCliOptions(false);
    setShowCwdEditor(false);
    setModelSelection(readModelSelectionStorage(null));
    setActiveHarness(readSavedHarness());
  }, [clearPendingNewSessionView]);

  // Sync external initialSessionId (e.g. from URL ?session= or clicking "⊕ 新建").
  // Skip resetting on initial mount when already null so URL-hydrated launch chips (?skill=, ?apps=, ?mcp=)
  // attached by useSkillMcpPalette on mount are NOT wiped out in the same commit.
  const prevInitialSessionIdRef = useRef<string | null>(initialSessionId ?? null);
  useEffect(() => {
    const nextId = initialSessionId ?? null;
    const prevId = prevInitialSessionIdRef.current;
    prevInitialSessionIdRef.current = nextId;
    if (!nextId) {
      if (prevId !== null) {
        resetToFreshChat();
      }
      return;
    }
    if (nextId === selectedIdRef.current) return;
    setSelectedId(nextId);
    setDraft(readDraftStorage(nextId));
    setModelSelection(readModelSelectionStorage(nextId));
    setQuotedText(null);
    setAttachedChips([]);
    clearArenaOnlyRef.current();
    dismissInlineSquadRef.current();
    setInlineSetupCards([]);
    setShowCliOptions(false);
  }, [initialSessionId, resetToFreshChat]);

  const lastHandledNewChatNonceRef = useRef<number>(newChatNonce);
  useEffect(() => {
    if (newChatNonce > 0 && newChatNonce !== lastHandledNewChatNonceRef.current) {
      lastHandledNewChatNonceRef.current = newChatNonce;
      resetToFreshChat();
    }
  }, [newChatNonce, resetToFreshChat]);

  useEffect(() => {
    if (!prefillDraft || !prefillDraft.text) return;
    setDraft(prefillDraft.text);
    setCaretPos(prefillDraft.text.length);
    onPrefillDraftConsumed?.();
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 30);
  }, [prefillDraft, onPrefillDraftConsumed]);

  useEffect(() => {
    if (!selectedCompanion) return;
    const norm = normalizeBotProfile(selectedCompanion);
    setActiveHarness(selectedCompanion.defaultHarness || 'claude-code');
    if (norm.avatar.linkedWorkspace) {
      setWorkspaceRoot(norm.avatar.linkedWorkspace);
    }
    setAttachedChips((prev) => {
      const chipKey = `bot:${selectedCompanion.id}`;
      if (prev.some((c) => c.key === chipKey)) return prev;
      return [
        ...prev,
        {
          key: chipKey,
          type: 'bot',
          label: selectedCompanion.name,
          content: selectedCompanion.rolePrompt ?? undefined,
        },
      ];
    });
    onClearCompanion?.();
    setTimeout(() => textareaRef.current?.focus(), 0);
  }, [selectedCompanion, onClearCompanion]);

  useEffect(() => {
    writeDraftStorage(selectedId, draft);
  }, [selectedId, draft]);

  const loadTier2Deferred = useCallback(async () => {
    if (tier2LoadedRef.current) return;
    tier2LoadedRef.current = true;
    try {
      const cat = await apiRequest<CatalogSummary>('/api/v1/models/catalog').catch(() => null);
      const extraEps = readCustomLocalEndpoints(cat?.customProviders ?? []);
      const [disc, w, localProbe, skillList, botList, memList] = await Promise.all([
        discoverLocalModelsDualPlane(undefined, extraEps.length > 0 ? extraEps : undefined)
          .then((r) => r.report)
          .catch(() => ({ models: [] })),
        apiRequest<AccountWalletView>('/api/v1/billing/wallet').catch(() => null),
        probeLocalServices().catch(() => ({ services: [], harnesses: [], desktop: null })),
        apiRequest<SkillSummary[]>('/api/v1/skills').catch(() => []),
        apiRequest<BotSummary[]>('/api/v1/bots').catch(() => []),
        memoryApi.list().catch(() => []),
      ]);
      setLocalModels(disc.models ?? []);
      setWallet(w);
      if (localProbe.harnesses && localProbe.harnesses.length > 0) {
        setCliHarnesses(localProbe.harnesses);
        try {
          window.localStorage.setItem(CLI_HARNESSES_CACHE_KEY, JSON.stringify(localProbe.harnesses));
        } catch {
          // ignore quota errors
        }
      }
      setSkills(skillList); setBots(botList); setMemories(memList);
      void skillMcp.loadMcpCatalog();
    } finally {
      setTier2BootReady(true);
    }
  }, [skillMcp.loadMcpCatalog]);

  const loadModelsAndPalettes = useCallback(async () => {
    try {
      const [cat, mcm] = await Promise.all([
        apiRequest<CatalogSummary>('/api/v1/models/catalog').catch(() => null),
        apiRequest<ManagedCloudModelView[]>('/api/v1/billing/managed-models?onlyConfigured=true').catch(() => []),
      ]);
      if (cat?.customProviders) {
        setProviders(cat.customProviders.filter((p) => p.enabled));
      }
      setCloudModels(mcm.filter((m) => m.enabled && m.configured));
    } finally {
      setModelsBootReady(true);
    }
    tier2LoadedRef.current = false;
    scheduleIdleTask(() => {
      void loadTier2Deferred();
    }, 1800);
  }, [loadTier2Deferred]);

  // Fail-open boot readiness timer so offline/local mode auto-resumes promptly
  useEffect(() => {
    if (modelsBootReady) return;
    const tmr = window.setTimeout(() => setModelsBootReady(true), 400);
    return () => window.clearTimeout(tmr);
  }, [modelsBootReady]);

  // Trigger Tier 2 immediately on demand when user interacts with @ mentions or CLI selectors
  useEffect(() => {
    if (draft.includes('@') || draft.startsWith('/') || showCliOptions) {
      void loadTier2Deferred();
    }
  }, [draft, showCliOptions, loadTier2Deferred]);

  useEffect(() => {
    const trimmed = workspaceRoot.trim();
    if (!trimmed || trimmed === '.') { setPaletteFiles([]); return; }
    const loadTree = () => {
      if (workspaceTreeLoadedForRef.current === trimmed) return;
      workspaceTreeLoadedForRef.current = trimmed;
      fetchWorkspaceTree(trimmed, 4, 250)
        .then(({ entries, plane }) => {
          setExecPlane(plane);
          setPaletteFiles(entries.filter((e) => !e.isDir));
        })
        .catch(() => setPaletteFiles([]));
    };
    if (draft.includes('@') || (inspectorOpen && inspectorTab === 'files')) {
      loadTree();
      return;
    }
    return scheduleIdleTask(loadTree, 2200);
  }, [workspaceRoot, draft, inspectorOpen, inspectorTab]);

  const fetchSessionDetail = useCallback(async (id: string) => {
    return apiRequest<SessionDetailView>(`/api/v1/sessions/${id}`);
  }, []);

  const lastAppliedDetailRef = useRef<SessionDetailView | null>(null);
  const applySessionDetail = useCallback((d: SessionDetailView, opts?: { syncWorkspace?: boolean }) => {
    if (!selectedIdRef.current || d.session.session.id !== selectedIdRef.current) return;
    lastAppliedDetailRef.current = d;
    setDetail(d);
    setActiveHarness(d.session.session.harnessKind);
    const cwd = opts?.syncWorkspace ? d.session.session.workingDir?.trim() : '';
    if (!cwd || cwd === '.') return;
    if (!extractProjectWorktreeInfo(cwd)) { setWorkspaceRoot(cwd); return; }
    void resolveLiveWorkspaceRoot(cwd).then((live) => {
      if (selectedIdRef.current === d.session.session.id) setWorkspaceRoot(live);
    });
  }, []);

  const loadDetail = useCallback(
    async (id: string, opts?: { syncWorkspace?: boolean }) => {
      setSessionLoading(true);
      setSessionLoadError(null);
      try {
        const d = await fetchSessionDetail(id);
        if (selectedIdRef.current !== id) return;
        applySessionDetail(d, opts);
        setSessionLoading(false);
      } catch (err) {
        if (selectedIdRef.current !== id) return;
        setSessionLoading(false);
        setSessionLoadError(err instanceof Error ? err.message : String(err));
        throw err;
      }
    },
    [fetchSessionDetail, applySessionDetail],
  );

  useEffect(() => {
    void loadModelsAndPalettes();
    const syncBots = () => { void apiRequest<BotSummary[]>('/api/v1/bots').then(setBots).catch(() => {}); };
    const syncModelPrefs = () => {
      setHiddenModelMap(readJsonMap<Record<string, boolean>>(PREF_HIDDEN_KEY, {}));
    };
    const onEnterpriseEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<EnterpriseRealtimeEvent>).detail;
      if (detail?.topic === 'enterprise.models.updated') {
        void loadModelsAndPalettes();
      }
    };
    window.addEventListener('mateone:bots-updated', syncBots);
    window.addEventListener('mateone:model-prefs-updated', syncModelPrefs);
    window.addEventListener('mateone:effort-prefs-updated', syncModelPrefs);
    window.addEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
    return () => {
      window.removeEventListener('mateone:bots-updated', syncBots);
      window.removeEventListener('mateone:model-prefs-updated', syncModelPrefs);
      window.removeEventListener('mateone:effort-prefs-updated', syncModelPrefs);
      window.removeEventListener(ENTERPRISE_EVENT_NAME, onEnterpriseEvent);
    };
  }, [loadModelsAndPalettes]);

  useEffect(() => {
    let cancelled = false;
    const onConnChanged = () => {
      tier2LoadedRef.current = false;
      void probeLocalServices()
        .then((report) => {
          if (!cancelled && report.harnesses && report.harnesses.length > 0) {
            setCliHarnesses(report.harnesses);
            try {
              window.localStorage.setItem(CLI_HARNESSES_CACHE_KEY, JSON.stringify(report.harnesses));
            } catch {
              // ignore
            }
          }
        })
        .catch(() => {
          // ignore transient probe error
        });
    };
    window.addEventListener(CONNECTION_CHANGED_EVENT, onConnChanged);
    return () => {
      cancelled = true;
      window.removeEventListener(CONNECTION_CHANGED_EVENT, onConnChanged);
    };
  }, []);

  // Crash-evidenced automatic resume: wait for tier-2 model/CLI discovery and local runtime health before claiming
  useEffect(() => {
    if (!selectedId || !detail || detail.session.session.id !== selectedId || streaming || !modelsBootReady) {
      return;
    }
    const resumeGuards = {
      contextClearedAtMs: getSessionContextReset(selectedId)?.resetAtMs ?? null,
      awaitingUserAnswer: Boolean(extractLatestClarificationCard(detail.messages)),
    };
    const candidate = peekAutoResumeCandidate(selectedId, detail.messages, Date.now(), resumeGuards);
    if (!candidate) return;
    if (!tier2LoadedRef.current) {
      void loadTier2Deferred();
    }
    if (!tier2BootReady) {
      setAutoResumeNotice('检测到未完成任务，正在等待模型与本地引擎就绪…');
      return;
    }

    const ac = new AbortController();
    let clearTmr: number | null = null;
    const runResume = async () => {
      const targetSel = candidate.modelSelection || modelSelection;
      const needsLocalRuntime =
        targetSel.startsWith('cli::') || targetSel.startsWith('local::') || targetSel === 'auto';
      if (needsLocalRuntime) {
        const cfg = getConnectionConfig();
        setAutoResumeNotice('检测到未完成任务，正在连接本地执行引擎…');
        const healthy = await waitForLocalRuntimeHealth(
          [`${cfg.localRuntimeUrl}/health`, `${cfg.localBridgeUrl}/health`],
          { timeoutMs: 8_000, signal: ac.signal },
        );
        if (ac.signal.aborted) return;
        if (!healthy) {
          setAutoResumeNotice('本地执行引擎尚未就绪，请稍后点击重试继续任务');
          return;
        }
      }
      if (ac.signal.aborted) return;

      const claimed = claimTurnForAutoResume(selectedId, detail.messages, Date.now(), resumeGuards);
      if (!claimed) return;
      if (claimed.externalSessionId) {
        const claimSel = claimed.modelSelection || modelSelection;
        const route = resolveRouteForSelection(claimSel);
        if (route.route === 'cli' && route.cliHarnessKind) {
          const effCred = resolveEffectiveCliCredentialMode(route.cliHarnessKind);
          externalCliSessionRef.current[`${selectedId}::${route.cliHarnessKind}::${effCred}`] =
            claimed.externalSessionId;
        } else if (route.route === 'local' || (route.route === 'custom' && isMagpieModel(route.localModelMeta))) {
          const mp = resolveMagpieExecutionTarget(route.localModelMeta, cliHarnesses, cliPrefsMap);
          if (mp?.mode === 'cli') {
            externalCliSessionRef.current[`${selectedId}::${mp.cliKind}::magpie:${mp.baseUrl}`] =
              claimed.externalSessionId;
          }
        }
      }
      const prior =
        claimed.mode === 'continue_interrupted' ? detail.messages : detail.messages.slice(0, -1);
      setAutoResumeNotice(`检测到上次中断未完成，已自动续接任务执行（第 ${claimed.attempt} 次恢复）`);
      setResumableBannerTick((n) => n + 1);
      clearTmr = window.setTimeout(() => setAutoResumeNotice(null), 6000);
      try {
        const started = await sendStreamRef.current?.(claimed.prompt, [], {
          skipUserPersistence: true,
          priorMessagesOverride: prior,
          selectionOverride: claimed.modelSelection || undefined,
          sessionIdOverride: selectedId,
          trustBypass: true,
        });
        if (started === false && !isAppUnloadingRef.current) {
          releaseBootAutoResumeClaim(selectedId);
        }
      } catch (err) {
        if (
          !isAppUnloadingRef.current &&
          isTransientStreamDisconnectError(err instanceof Error ? err.message : String(err))
        ) {
          releaseBootAutoResumeClaim(selectedId);
        }
      }
    };
    void runResume();
    return () => {
      ac.abort();
      if (clearTmr != null) window.clearTimeout(clearTmr);
    };
  }, [selectedId, detail, streaming, modelsBootReady, tier2BootReady, loadTier2Deferred]);

  useEffect(() => {
    if (sessionsRefreshKey > 0 && selectedId && !streaming) {
      void loadDetail(selectedId).catch(() => {
        // tolerate deleted session race
      });
    }
  }, [sessionsRefreshKey, selectedId, streaming, loadDetail]);

  useEffect(() => {
    if (!selectedId) {
      lastWsSyncedSidRef.current = null;
      setDetail(null);
      setSessionLoading(false);
      setSessionLoadError(null);
      return;
    }
    if (skipNextDetailLoadRef.current) {
      skipNextDetailLoadRef.current = false;
      lastWsSyncedSidRef.current = selectedId;
      setSessionLoading(false);
      setSessionLoadError(null);
      return;
    }
    const shouldSyncWs = lastWsSyncedSidRef.current !== selectedId;
    lastWsSyncedSidRef.current = selectedId;
    void loadDetail(selectedId, { syncWorkspace: shouldSyncWs }).catch(() => {
      setDetail(null);
    });
  }, [selectedId, loadDetail]);

  useEffect(() => {
    if (!userPinnedBottomRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    const frame = window.requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [detail?.messages.length, optimisticUserText, streamBuffer, cliThinking, cliTools.length]);

  const selectSession = useCallback(
    (sid: string | null) => {
      setSelectedId(sid);
      setDraft(readDraftStorage(sid));
      setModelSelection(readModelSelectionStorage(sid));
      setQuotedText(null);
      setAttachedChips([]);
      clearArenaOnlyRef.current();
      dismissInlineSquadRef.current();
      setInlineSetupCards([]);
      if (!sid) {
        clearPendingNewSessionView();
        setDetail(null);
      }
      onSessionChange?.(sid);
      setTimeout(() => textareaRef.current?.focus(), 0);
    },
    [onSessionChange, clearPendingNewSessionView],
  );

  const handleHandoff = async (targetHarness: string) => {
    setActiveHarness(targetHarness);
    const matchedCli = cliHarnesses.find(
      (h) =>
        h.kind === targetHarness &&
        (h.available || Boolean(cliPrefsMap[h.kind]?.customBinaryPath?.trim())),
    );
    if (matchedCli && (modelSelection === 'auto' || modelSelection.startsWith('cli::'))) {
      const nextSel = `cli::${matchedCli.kind}`;
      setModelSelection(nextSel);
      writeModelSelectionStorage(nextSel, selectedId, matchedCli.displayName || matchedCli.kind);
    }
    if (!selectedId || !detail || targetHarness === detail.session.session.harnessKind) return;
    try {
      await apiRequest(`/api/v1/sessions/${selectedId}/handoff`, {
        method: 'POST',
        body: JSON.stringify({ targetHarness, summaryText: `Switched in Chat to ${targetHarness}` }),
      });
      await loadDetail(selectedId);
      onSessionsMutated?.();
    } catch {
      // tolerate transient handoff error
    }
  };

  const resolveRouteForSelection = useCallback(
    (sel: string) =>
      resolveRouteForSelectionPure({
        sel,
        localModels,
        providers,
        hiddenModelMap,
        cliHarnesses,
        cliPrefsMap,
      }),
    [localModels, providers, hiddenModelMap, cliHarnesses, cliPrefsMap],
  );
  const selectedSupportedEfforts = useMemo(() => {
    if (modelSelection.startsWith('cloud::')) {
      const cid = modelSelection.slice('cloud::'.length);
      const cm = cloudModels.find((m) => m.modelId === cid);
      if (cm?.supportsThinking) {
        return ['low', 'medium', 'high'];
      }
    }
    return resolveRouteForSelection(modelSelection).localModelMeta?.supportedEfforts;
  }, [cloudModels, modelSelection, resolveRouteForSelection]);
  const effortCtrl = useReasoningEffort(modelSelection, selectedSupportedEfforts);

  const modelSourceOptions = useMemo<UiSelectOption[]>(
    () =>
      buildModelSourceOptions({
        t,
        locale,
        cloudModels,
        wallet,
        cliHarnesses,
        cliPrefsMap,
        localModels,
        hiddenModelMap,
        providers,
        currentSelection: modelSelection,
        cachedSelectionLabel: readCachedModelLabel(modelSelection),
      }),
    [cliHarnesses, cliPrefsMap, cloudModels, hiddenModelMap, localModels, locale, modelSelection, providers, t, wallet],
  );

  const detectedCliModels = useMemo(
    () => buildDetectedCliModelMap(cliHarnesses, cliPrefsMap),
    [cliHarnesses, cliPrefsMap],
  );

  const handleModelSelectionChange = useCallback(
    (next: string) => {
      setModelSelection(next);
      const matchedLabel = modelSourceOptions.find((o) => o.value === next)?.label ?? null;
      writeModelSelectionStorage(next, selectedIdRef.current, matchedLabel);
    },
    [modelSourceOptions],
  );

  useEffect(() => {
    const liveLabel = modelSourceOptions.find(
      (o) => o.value === modelSelection && o.group !== t('ws.route.selectedModelGroup'),
    )?.label;
    if (liveLabel) writeCachedModelLabel(modelSelection, liveLabel);
    const nextLocal = reconcileLocalModelSelectionPure(
      modelSelection,
      localModels.length > 0,
      modelSourceOptions,
      locale,
    );
    if (nextLocal) {
      setModelSelection(nextLocal);
      writeModelSelectionStorage(nextLocal, selectedId, modelSourceOptions.find((o) => o.value === nextLocal)?.label);
    }
  }, [localModels.length, locale, modelSelection, modelSourceOptions, selectedId, t]);

  // Idle prewarm for Codex app-server so the next turn skips cold-spawn latency
  useEffect(() => {
    const trimmedRoot = workspaceRoot.trim();
    if (!trimmedRoot || !modelsBootReady) return;
    const isCodexSelected =
      modelSelection.toLowerCase().includes('codex') ||
      modelSourceOptions.some(
        (opt) => opt.value === modelSelection && opt.value.toLowerCase().includes('codex'),
      );
    if (!isCodexSelected) return;
    const timer = window.setTimeout(() => {
      const pref = cliPrefsMap['codex'];
      const credMode = resolveEffectiveCliCredentialMode('codex');
      prewarmCodexAppServer({
        cwd: trimmedRoot,
        binaryPath: pref?.customBinaryPath?.trim() || undefined,
        credentialMode: credMode,
        baseUrl: credMode === 'bridge' ? getConnectionConfig().localBridgeUrl : undefined,
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [modelSelection, workspaceRoot, modelsBootReady, cliPrefsMap, modelSourceOptions]);

  const describeSelectionLabel = (sel: string): string => {
    return modelSourceOptions.find((o) => o.value === sel)?.label ?? sel;
  };

  const {
    compareMode,
    setCompareMode,
    debateMode,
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
  } = useWorkspaceArena({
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
    priorMessages: detail?.messages ?? [],
    abortRef: arenaAbortRef,
    setStreaming: (v: boolean) => {
      if (v) arenaHandleRef.current ??= beginSessionStream(selectedIdRef.current ?? '__pending_arena', null, null);
      else { arenaHandleRef.current?.finish(); arenaHandleRef.current = null; }
    },
    resetStreamingState: () => { arenaHandleRef.current?.finish(); arenaHandleRef.current = null; },
    upsertToolCall, completeToolCall, fetchSessionDetail, applySessionDetail,
    setOptimisticUserText: (val: string | null) => { if (val === null) arenaHandleRef.current?.clearOptimisticUserText(); },
    loadDetail,
    setWallet,
    onSessionsMutated,
  });

  resetArenaRef.current = resetArena;
  clearArenaOnlyRef.current = () => setArenaState(null);

  const resolveAttachedContext = (chips: AttachedContextChip[], promptText?: string): Promise<string> =>
    resolveAttachedContextPure(workspaceRoot, chips, promptText);

  const {
    inlineSetupCards,
    setInlineSetupCards,
    handleExecuteInlineSetupCard,
    tryStartConversationalSetup,
  } = useInlineSetupCards({
    onReloadModelsAndPalettes: loadModelsAndPalettes,
    onSessionsMutated,
  });

  const { notifyTurnOutcome } = useWorkspaceNotifications({
    pendingPermissions: eng.permissionCards,
    onSelectSession: selectSession,
  });
  const sendStreamRef = useRef<((p?: string, c?: AttachedContextChip[], o?: Record<string, unknown>) => Promise<boolean> | void) | null>(null);
  const sessionGoal = useSessionGoal({
    selectedId,
    activeHarness,
    workspaceRoot,
    streaming,
    onEnsureSessionSelected: (sid, created) => {
      selectedIdRef.current = sid;
      skipNextDetailLoadRef.current = true;
      setSelectedId(sid);
      if (created) setDetail({ session: created, messages: [] });
      onSessionChange?.(sid);
      onSessionsMutated?.();
    },
    onDispatchGoalTurn: (prompt, sid, systemDirective) => {
      void sendStreamRef.current?.(prompt, [], {
        goalOrigin: 'goal',
        goalDirectiveSystemPrompt: systemDirective,
        sessionIdOverride: sid,
        trustBypass: true,
      });
    },
    onStopSessionStream: (sid) => {
      stopSessionStream(sid, (tid) => void cancelLocalCliTurn(tid));
    },
  });
  const trustGate = useWorkspaceTrustGate({
    workspaceRoot,
    cliPermissionMode,
    onSetPermissionMode: setCliPermissionMode,
    isCliTurnForSelection: (sel) => resolveRouteForSelection(sel).route === 'cli',
    activeSelection: modelSelection,
    onDispatchTurn: (payload, trustBypass) => void sendStreamRef.current?.(payload.promptOverride, payload.extraChips as AttachedContextChip[] | undefined, { ...(payload.options ?? {}), trustBypass }),
  });

  const handleSendStream = async (
    promptOverride?: string,
    extraChips?: AttachedContextChip[],
    options?: {
      skipUserPersistence?: boolean;
      priorMessagesOverride?: SessionMessage[];
      quoteOverride?: string | null;
      selectionOverride?: string;
      failoverAttempted?: boolean;
      sessionIdOverride?: string | null; permissionOverride?: WorkspacePermissionMode;
      credentialModeOverride?: 'native' | 'bridge'; trustBypass?: boolean;
      goalOrigin?: 'goal' | 'user';
      goalDirectiveSystemPrompt?: string;
    },
  ): Promise<boolean> => {
    const rawInput = promptOverride ?? draft; const rawUserText = rawInput.trim();
    const activeChips = extraChips ?? attachedChips;
    if (activeChips.length > 0) lastTurnChipsRef.current = activeChips;
    const activeQuote = options?.quoteOverride !== undefined ? options.quoteOverride : (promptOverride ? null : quotedText);
    const skipUserPersistence = Boolean(options?.skipUserPersistence);
    const activeSelection = options?.selectionOverride ?? modelSelection;
    const effectiveSelectedId = options?.sessionIdOverride !== undefined ? options.sessionIdOverride : (selectedIdRef.current ?? selectedId);
    if ((!rawUserText && activeChips.length === 0 && !activeQuote?.trim()) || (streaming && !options?.failoverAttempted)) return false;
    if (!options?.trustBypass && !options?.failoverAttempted && !trustGate.checkOrPrompt({ promptOverride, extraChips, options })) return false;

    const displayPrompt =
      rawUserText ||
      activeChips.map((c) => (c.type === 'skill' || c.type === 'mcp' ? c.label : `@${c.label}`)).join(' ') ||
      t('workspace.defaultQuotedPrompt');

    if (!promptOverride) {
      setDraft('');
      writeDraftStorage(effectiveSelectedId, '');
      setQuotedText(null);
      setAttachedChips([]);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
    if (!options?.failoverAttempted) {
      setSessionError(effectiveSelectedId, null);
    }

    if (/^\/clear(?:\s+context)?$/i.test(rawUserText)) { handleContextResetCommand(effectiveSelectedId, detail?.messages ?? []); return true; }
    if (options?.goalOrigin !== 'goal') {
      const wfCmd = parseWorkflowSlashCommand(rawUserText);
      if (wfCmd) {
        setWorkflowRunnerQuery(wfCmd.query || undefined);
        setWorkflowRunnerOpen(true);
        return true;
      }
      const dbCmd = parseDbSlashCommand(rawUserText);
      if (dbCmd) {
        if (dbCmd.action === 'open' || dbCmd.action === 'discover') {
          setDbDrawerTab('connections');
          setDbDrawerConnId(dbCmd.target);
          setDbDrawerOpen(true);
          return true;
        }
        if (dbCmd.action === 'inspect') {
          setDbDrawerTab('inspect');
          setDbDrawerConnId(dbCmd.target);
          setDbDrawerOpen(true);
          return true;
        }
        // dbCmd.action === 'query' falls through into AI agent chat with explicit @db hint
      }
      const goalCmd = parseGoalSlashCommand(rawUserText);
      if (goalCmd) {
        if (goalCmd.action === 'open-dialog') { sessionGoal.openCreateDialog(); return true; }
        if (goalCmd.action === 'list') {
          if (!(await tryStartConversationalSetup(rawInput, activeQuote))) {
            sessionGoal.openCreateDialog();
          }
          return true;
        }
        if (goalCmd.action === 'set') { void sessionGoal.startGoal(goalCmd.objective); return true; }
        if (goalCmd.action === 'clear') { void sessionGoal.clearGoal(); return true; }
        if (goalCmd.action === 'pause') { void sessionGoal.pauseGoal(); return true; }
        if (goalCmd.action === 'resume') { void sessionGoal.resumeGoal(); return true; }
      } else {
        sessionGoal.cancelContinuationTimer();
      }
    }
    const canTrySetup = options?.goalOrigin !== 'goal' && activeChips.length === 0 && (!activeQuote || rawUserText.startsWith('/') || rawUserText.startsWith('>'));
    if (canTrySetup && (await tryStartConversationalSetup(rawInput, activeQuote))) {
      return true;
    }

    userPinnedBottomRef.current = true;
    setShowScrollBottom(false);
    const activeBotChipName = activeChips.find((c) => c.type === 'bot')?.label ?? null;
    const streamKey = effectiveSelectedId ?? `__pending_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const handle = beginSessionStream(
      streamKey,
      skipUserPersistence ? null : displayPrompt,
      activeBotChipName ?? selectedCompanion?.name ?? findLastCompanionName(detail?.messages ?? []),
    );
    let activeTargetSessionId = effectiveSelectedId;
    let turnGen = effectiveSelectedId
      ? turnStopRegistryRef.current.beginTurn(effectiveSelectedId)
      : 0;
    let turnCompleted = false;
    let turnInterrupted = false;
    let turnFailed = false;
    let turnErrorMsg: string | undefined;
    let turnSawToolUse = false;
    let withdrawnBeforeDispatch = false;
    let userTurnPersisted = skipUserPersistence;
    let latestTurnDetail: SessionDetailView | null = null;
    let didAutoFailover = false;
    const recoverUnsentPayloadIfNeeded = () => {
      const recovery = resolvePreDispatchStopRecovery({
        skipUserPersistence: userTurnPersisted,
        cancelledText: rawInput,
        cancelledChips: activeChips,
        cancelledQuote: activeQuote ?? null,
        currentDraft: composerSnapshotRef.current.draft,
        currentChipsCount: composerSnapshotRef.current.attachedChips.length,
        currentQuote: composerSnapshotRef.current.quotedText,
      });
      if (recovery.action === 'restore_draft') {
        setDraft(recovery.text);
        writeDraftStorage(activeTargetSessionId ?? selectedIdRef.current, recovery.text);
        setAttachedChips(recovery.chips);
        setQuotedText(recovery.quotedText);
      } else if (recovery.action === 'pause_queue') {
        turnQueue.setQueueHeld(true);
        turnQueue.enqueueTurn(recovery.entry);
      }
    };
    const abortBeforeDispatch = () => {
      withdrawnBeforeDispatch = true;
      if (activeTargetSessionId && turnGen > 0) {
        turnStopRegistryRef.current.forgetWithdrawnStop(activeTargetSessionId, turnGen);
      }
      clearSessionInterrupted(handle.getKey());
      clearSessionInterrupted(activeTargetSessionId);
      recoverUnsentPayloadIfNeeded();
      handle.setError(t('stream.stoppedBeforeDispatchNotice'));
    };
    const applyTurnDetail = (d: SessionDetailView, opts?: { syncWorkspace?: boolean }) => {
      if (d.session.session.id === activeTargetSessionId) {
        latestTurnDetail = d;
      }
      applySessionDetail(d, opts);
    };
    let lastCheckpointWriteMs = 0;
    let checkpointTextPreview = '';
    const flushLiveCheckpoint = (sid: string | null, summary: string, force = false) => {
      if (!sid || !summary.trim()) return;
      const meta = activeTurnMetaRef.current.get(sid);
      if (meta) {
        meta.latestProgress = summary;
      }
      const now = Date.now();
      if (!force && now - lastCheckpointWriteMs < 1_500) return;
      lastCheckpointWriteMs = now;
      updateInFlightTurnCheckpoint(sid, { partialProgressSummary: summary }, now);
    };
    const onTurnToolCall = (tc: Parameters<typeof handle.upsertTool>[0]) => {
      turnSawToolUse = true;
      handle.upsertTool(tc);
      if (activeTargetSessionId) {
        getCompactionStormTracker(activeTargetSessionId).recordToolWork(
          `${tc.toolName}:${(tc.inputPreview ?? '').slice(0, 100)}`,
        );
      }
      flushLiveCheckpoint(
        activeTargetSessionId,
        `Executed tool ${tc.toolName}: ${(tc.inputPreview ?? '').slice(0, 140)}`,
        true,
      );
    };
    const onTurnDelta = (delta: string) => {
      handle.appendDelta(delta);
      if (delta) {
        checkpointTextPreview = `${checkpointTextPreview}${delta}`.slice(-480);
        flushLiveCheckpoint(activeTargetSessionId, checkpointTextPreview, false);
      }
    };
    const resolvedPriorMessages = options?.priorMessagesOverride ?? detail?.messages ?? [];
    let injectedMemoryIds: string[] = [];

    try {
      const priorMessages = sliceMessagesAfterReset(effectiveSelectedId, options?.priorMessagesOverride ?? detail?.messages ?? []);
      const contextBlock = await resolveAttachedContext(activeChips, displayPrompt);
      const clippedQuote = activeQuote
        ? activeQuote
            .split(/\r?\n/)
            .slice(0, 40)
            .join('\n')
            .slice(0, 2000)
            .trim()
        : '';
      const quoteBlock = clippedQuote ? `<quote>\n${clippedQuote}\n</quote>` : '';
      const composedPrompt = [
        quoteBlock,
        contextBlock,
        displayPrompt,
      ]
        .filter(Boolean)
        .join('\n\n');

      const baseRoute = resolveRouteForSelection(activeSelection);
      const companionRes = resolveActiveCompanions({
        activeChips,
        bots,
        selectedCompanion: selectedCompanion ?? findCompanionForSession(selectedId, bots),
        priorMessages,
      });
      const singleCompanionExec =
        companionRes.companions.length === 1
          ? resolveCompanionExecution({
              bot: companionRes.companions[0],
              explicit: companionRes.explicit,
              baseRoute,
              baseSelection: activeSelection,
              cliHarnesses,
              cliPrefsMap,
              workspaceRoot,
              skills,
              memories,
              resolveRoute: resolveRouteForSelection,
              describeSelectionLabel,
              locale,
            })
          : null;
      const overrides = singleCompanionExec?.effectiveRoute ?? baseRoute;
      const effectiveCwd =
        singleCompanionExec?.workspaceOverride || workspaceRoot.trim() || '.';
      const cleanExecPrompt = singleCompanionExec
        ? stripCompanionXmlTags(composedPrompt) || displayPrompt
        : composedPrompt;
      const skillMcpPrompt = buildSkillAndMcpSystemPrompt(activeChips, skillMcp.liveMcpBaseUrl, skills);
      let dynamicMemoryBlock: string | undefined;
      if (priorMessages.length === 0) {
        try {
          const retrieved = await Promise.race([
            memoryApi.retrieve(buildMemoryRetrieveInput(displayPrompt)),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 350)),
          ]);
          if (retrieved && Array.isArray(retrieved.hits)) {
            const scopedHits = selectScopedMemoryHits(retrieved.hits, effectiveCwd);
            injectedMemoryIds = extractInjectedMemoryIds(scopedHits);
            const md = formatScopedMemoryMarkdown(scopedHits, retrieved.contextMarkdown);
            if (md.trim()) {
              dynamicMemoryBlock = `<mateone_memory_index>\n${md.trim()}\n</mateone_memory_index>`;
            }
          }
        } catch {
          // fallback cleanly to local scoped memory index below
        }
      }
      const baseSysPrompt = singleCompanionExec
        ? mergeSystemPrompts(singleCompanionExec.systemPrompt, dynamicMemoryBlock)
        : priorMessages.length === 0
          ? dynamicMemoryBlock ?? buildScopedMemoryContextBlock(memories, effectiveCwd) ?? undefined
          : undefined;
      const latestPriorAssistant = [...priorMessages].reverse().find((m) => m.role === 'assistant')?.contentText ?? '';
      const goalSysNote =
        options?.goalDirectiveSystemPrompt ??
        (options?.goalOrigin !== 'goal' &&
        shouldPrependGoalInactiveNote({
          goal: sessionGoal.goal,
          latestAssistantText: latestPriorAssistant,
        })
          ? buildGoalInactiveNote(isZh)
          : undefined);
      const cliSystemPrompt = mergeSystemPrompts(
        mergeSystemPrompts(baseSysPrompt, skillMcpPrompt),
        goalSysNote,
      );
      const companionMeta = singleCompanionExec
        ? {
            name: singleCompanionExec.companion.name,
            harness: singleCompanionExec.effectiveSelection,
          }
        : undefined;
      if (singleCompanionExec) {
        handle.setCompanionName(singleCompanionExec.companion.name);
      }
      let targetSessionId = effectiveSelectedId;

      if (handle.abortController.signal.aborted) {
        abortBeforeDispatch();
        return false;
      }

      if (!targetSessionId) {
        const created = await apiRequest<SessionView>('/api/v1/sessions', {
          method: 'POST',
          body: JSON.stringify({
            title: deriveSessionTitle(displayPrompt),
            harnessKind: overrides.cliHarnessKind ?? activeHarness,
            workingDir: effectiveCwd,
            providerId: overrides.providerId && overrides.providerId !== 'local-auto' && overrides.providerId !== 'none'
              ? overrides.providerId
              : undefined,
            modelId: singleCompanionExec?.modelOverride ?? overrides.modelId,
            imInboxBound: false,
          }),
        });
        targetSessionId = created.session.id;
        activeTargetSessionId = targetSessionId;
        migrateSessionQueueBucket(null, targetSessionId);
        handle.rebindSession(targetSessionId);
        writeModelSelectionStorage(
          singleCompanionExec?.effectiveSelection ?? activeSelection,
          targetSessionId,
          describeSelectionLabel(singleCompanionExec?.effectiveSelection ?? activeSelection),
        );
        if (selectedIdRef.current === null) {
          selectedIdRef.current = targetSessionId;
          skipNextDetailLoadRef.current = true;
          setSelectedId(targetSessionId);
          setDetail({ session: created, messages: [] });
          onSessionChange?.(targetSessionId);
        }
        onSessionsMutated?.();
      }
      if (singleCompanionExec && targetSessionId) void bindCompanionTurnSession({ bot: singleCompanionExec.companion, sessionId: targetSessionId, title: deriveSessionTitle(displayPrompt) });

      // Multi-Companion @A @B or Arena PK Concurrent Dual-Route Execution
      if (companionRes.companions.length >= 2 || (compareMode && compareSelection !== activeSelection)) {
        const dualSpecs =
          companionRes.companions.length >= 2
            ? companionRes.companions.slice(0, 2).map((bot) => {
                const ex = resolveCompanionExecution({
                  bot,
                  explicit: true,
                  baseRoute,
                  baseSelection: activeSelection,
                  cliHarnesses,
                  cliPrefsMap,
                  workspaceRoot,
                  skills,
                  memories,
                  resolveRoute: resolveRouteForSelection,
                  describeSelectionLabel,
                  locale,
                });
                return {
                  label: `${bot.name} · ${ex.routeBadge}`,
                  selection: ex.effectiveSelection,
                  routeOverride: ex.effectiveRoute,
                  systemPrompt: ex.systemPrompt,
                  executionPromptOverride: stripCompanionXmlTags(composedPrompt) || displayPrompt,
                  modelOverride: ex.modelOverride,
                  permissionOverride: ex.permissionOverride,
                  companionName: bot.name,
                  companionHarness: ex.effectiveSelection,
                };
              })
            : [activeSelection, compareSelection].map((sel) => ({ label: describeSelectionLabel(sel), selection: sel }));
        arenaHandleRef.current = handle;
        await dispatchDualOrDebate({ targetSessionId, displayPrompt, composedPrompt, signal: handle.abortController.signal, leftSpec: dualSpecs[0], rightSpec: dualSpecs[1] });
        turnCompleted = true;
        return true;
      }

      if (targetSessionId) {
        if (turnGen === 0) {
          turnGen = turnStopRegistryRef.current.beginTurn(targetSessionId);
        }
        const lastKnownMessageId = priorMessages[priorMessages.length - 1]?.id ?? null;
        const activeTitle =
          detail?.session.session.id === targetSessionId ? detail.session.session.title : undefined;
        activeTurnMetaRef.current.set(targetSessionId, {
          prompt: composedPrompt || rawUserText,
          sessionTitle: activeTitle,
        });
        recordInFlightTurn({
          sessionId: targetSessionId,
          sessionTitle: activeTitle,
          prompt: composedPrompt || rawUserText,
          modelSelection: activeSelection,
          harnessKind: overrides.cliHarnessKind ?? activeHarness,
          workspaceRoot: effectiveCwd,
          lastKnownMessageId,
        });
        setResumableBannerTick((n) => n + 1);
      }
      if (handle.abortController.signal.aborted) {
        abortBeforeDispatch();
        return false;
      }

      let effectiveSkipUserPersistence = skipUserPersistence;
      if (!skipUserPersistence && targetSessionId) {
        const savedUpfront = await persistUserTurnUpfront({ targetSessionId, harnessKind: overrides.cliHarnessKind ?? activeHarness, composedPrompt, setDetail, setOptimisticUserText: () => handle.clearOptimisticUserText(), onSessionsMutated });
        if (savedUpfront) {
          effectiveSkipUserPersistence = true;
          userTurnPersisted = true;
        }
      }
      const guardActiveView = <T,>(fn: (ev: T) => void) => (ev: T) => { if (selectedIdRef.current === targetSessionId) fn(ev); };

      const effectivePermissionMode =
        options?.permissionOverride ?? singleCompanionExec?.permissionOverride ?? cliPermissionMode;
      const effectiveUserIntent = (rawUserText || composedPrompt).slice(0, 800);
      const onRequestToolApproval = (item: import('../../lib/engineeringApi').PendingPermissionItem) =>
        eng.requestLocalPermission(item, handle.abortController.signal);

      // Plane 2A: Local CLI Native / Bridge / Magpie Router Peer execution via Rust :8082
      const magpieTarget =
        overrides.route === 'local' || (overrides.route === 'custom' && isMagpieModel(overrides.localModelMeta))
          ? resolveMagpieExecutionTarget(overrides.localModelMeta, cliHarnesses, cliPrefsMap)
          : null;
      const activeCliKind =
        overrides.route === 'cli'
          ? overrides.cliHarnessKind
          : magpieTarget?.mode === 'cli'
            ? magpieTarget.cliKind
            : undefined;
      if (activeCliKind) {
        try {
          const cliRes = await executeCliTurnAndPersist({
            targetSessionId, cliKind: activeCliKind, composedPrompt,
            executionPromptOverride: singleCompanionExec ? cleanExecPrompt : undefined,
            systemPrompt: cliSystemPrompt,
            modelOverride: overrides.modelId ?? singleCompanionExec?.modelOverride,
            reasoningEffort: effortCtrl.effort,
            permissionOverride: options?.permissionOverride ?? singleCompanionExec?.permissionOverride,
            companionMeta,
            magpieBridge: magpieTarget?.mode === 'cli' ? { baseUrl: magpieTarget.baseUrl, supplier: magpieTarget.supplier, inputCostPerMtok: overrides.localModelMeta?.inputCostPerMtok, outputCostPerMtok: overrides.localModelMeta?.outputCostPerMtok } : undefined,
            priorMessages, skipUserPersistence: effectiveSkipUserPersistence, workspaceRoot: effectiveCwd, cliPermissionMode: effectivePermissionMode,
            effCredentialMode: options?.credentialModeOverride ?? resolveEffectiveCliCredentialMode(activeCliKind), pref: cliPrefsMap[activeCliKind], signal: handle.abortController.signal,
            externalCliSessionRef, activeCliTurnIdRef: handle.activeCliTurnIdRef, cliThinkingRef: handle.cliThinkingRef,
            onThinking: handle.appendThinking,
            onStatus: handle.setStatus,
            onToolCall: onTurnToolCall,
            onToolOutputDelta: handle.appendToolOutput,
            onToolResult: handle.completeTool,
            onPermissionRequest: guardActiveView(eng.handlePermissionRequest),
            onPermissionResolved: guardActiveView(eng.handlePermissionResolved),
            onUsageUpdate: guardActiveView(eng.setLiveUsage),
            onTurnChangeSet: guardActiveView(eng.handleTurnChangeSet),
            onDelta: onTurnDelta,
            onExternalSessionBound: (extId) => {
              updateInFlightTurnCheckpoint(targetSessionId, { externalSessionId: extId });
            },
            isAppUnloading: () => isAppUnloadingRef.current,
            flushPendingStream: handle.flush, fetchSessionDetail, applySessionDetail: applyTurnDetail, resetStreamingState: handle.finish, onSessionsMutated,
          });
          if (cliRes?.interrupted) {
            turnInterrupted = true;
            updateInFlightTurnCheckpoint(targetSessionId, {
              externalSessionId: cliRes.externalSessionId ?? undefined,
              partialProgressSummary: cliRes.partialSummary,
              interruptedReason: isAppUnloadingRef.current ? 'app_restart' : 'stream_interrupted',
            });
            return false;
          }
          turnCompleted = true;
          return true;
        } catch (cliErr) {
          const canBridgeFallback =
            magpieTarget?.mode === 'cli' &&
            Boolean(overrides.localBaseUrl || magpieTarget.baseUrl) &&
            Boolean(overrides.modelId) &&
            shouldFallbackMagpieCliToBridge(cliErr);
          if (!canBridgeFallback) throw cliErr;
          handle.clearOutputForFallback();
        }
      }

      // Plane 2B: Local Model direct execution via Rust :8081 (works even with remote cloud Boot)
      const bridgeBaseUrl =
        magpieTarget?.mode === 'bridge' ? magpieTarget.baseUrl : overrides.localBaseUrl;
      if ((overrides.route === 'local' || magpieTarget) && bridgeBaseUrl && overrides.modelId) {
        const handled = await executeLocalModelTurnAndPersist({
          targetSessionId, activeHarness, localBaseUrl: bridgeBaseUrl, modelId: overrides.modelId, reasoningEffort: effortCtrl.effort, localModelMeta: overrides.localModelMeta,
          composedPrompt, executionPromptOverride: singleCompanionExec ? cleanExecPrompt : undefined, systemPrompt: cliSystemPrompt,
          companionMeta, priorMessages, skipUserPersistence: effectiveSkipUserPersistence,
          permissionMode: effectivePermissionMode, workspaceRoot: effectiveCwd, userIntent: effectiveUserIntent, onRequestToolApproval,
          signal: handle.abortController.signal, cliThinkingRef: handle.cliThinkingRef,
          onThinking: handle.appendThinking, onToolCall: onTurnToolCall, onToolResult: handle.completeTool, onDelta: onTurnDelta,
          onInterrupted: () => {
            turnInterrupted = true;
            updateInFlightTurnCheckpoint(targetSessionId, {
              interruptedReason: isAppUnloadingRef.current ? 'app_restart' : 'stream_interrupted',
            });
          },
          isAppUnloading: () => isAppUnloadingRef.current,
          flushPendingStream: handle.flush, fetchSessionDetail, applySessionDetail: applyTurnDetail, resetStreamingState: handle.finish, onSessionsMutated,
        });
        if (handled) {
          if (turnInterrupted) return false;
          turnCompleted = true;
          return true;
        }
      }

      // Plane 2C: Custom BYOK provider via Rust :8081 when in Local Offline mode or targeting a loopback/Magpie endpoint
      const customEndpointUrl =
        overrides.localBaseUrl ?? providers.find((p) => p.id === overrides.providerId)?.baseUrl;
      if (
        overrides.route === 'custom' &&
        overrides.providerId &&
        (shouldUseLocalWorkspaceStore() || isLoopbackBaseUrl(customEndpointUrl))
      ) {
        const handled = await executeCustomBridgeTurnAndPersist({
          targetSessionId, activeHarness, providerId: overrides.providerId, providers, explicitModelId: overrides.modelId,
          composedPrompt, executionPromptOverride: singleCompanionExec ? cleanExecPrompt : undefined, systemPrompt: cliSystemPrompt,
          companionMeta, priorMessages, skipUserPersistence: effectiveSkipUserPersistence,
          permissionMode: effectivePermissionMode, workspaceRoot: effectiveCwd, userIntent: effectiveUserIntent, onRequestToolApproval,
          signal: handle.abortController.signal, cliThinkingRef: handle.cliThinkingRef,
          onThinking: handle.appendThinking, onToolCall: onTurnToolCall, onToolResult: handle.completeTool, onDelta: onTurnDelta,
          flushPendingStream: handle.flush, fetchSessionDetail, applySessionDetail: applyTurnDetail, resetStreamingState: handle.finish, onSessionsMutated,
        });
        if (handled) {
          turnCompleted = true;
          return true;
        }
      }

      if (shouldUseLocalWorkspaceStore()) {
        throw new Error(t('workspace.offlineLocalError'));
      }

      // Plane 1: Remote Boot SaaS Cloud (with balance debit), Custom BYOK, or Auto fallback
      await executeCloudTurnAndPersist({
        targetSessionId,
        composedPrompt,
        systemPrompt: cliSystemPrompt,
        overrides,
        activeHarness,
        priorMessages,
        permissionMode: effectivePermissionMode,
        workspaceRoot: effectiveCwd,
        userIntent: effectiveUserIntent,
        onRequestToolApproval,
        signal: handle.abortController.signal,
        cliThinkingRef: handle.cliThinkingRef,
        onThinking: handle.appendThinking,
        onToolCall: onTurnToolCall,
        onToolResult: handle.completeTool,
        onDelta: onTurnDelta,
        skipUserPersistence: effectiveSkipUserPersistence,
        flushPendingStream: handle.flush,
        fetchSessionDetail,
        applySessionDetail: applyTurnDetail,
        resetStreamingState: handle.finish,
        setWallet,
        onSessionsMutated,
      });
      turnCompleted = true;
    } catch (e) {
      const nextRoute = resolveFailoverRetryTarget({ error: e, failoverAttempted: options?.failoverAttempted, currentSelection: activeSelection, options: modelSourceOptions });
      if (nextRoute) {
        didAutoFailover = true;
        handle.finish();
        handleModelSelectionChange(nextRoute.value);
        setSessionError(activeTargetSessionId, t('ws.failover.autoSwitched', { from: describeSelectionLabel(activeSelection), to: nextRoute.label }));
        return handleSendStream(rawUserText, activeChips, { skipUserPersistence: true, priorMessagesOverride: resolvedPriorMessages, quoteOverride: activeQuote, selectionOverride: nextRoute.value, failoverAttempted: true, sessionIdOverride: activeTargetSessionId, goalOrigin: options?.goalOrigin, goalDirectiveSystemPrompt: options?.goalDirectiveSystemPrompt });
      }
      if ((e as Error).name !== 'AbortError') {
        if (!userTurnPersisted) {
          recoverUnsentPayloadIfNeeded();
        }
        turnFailed = true;
        turnErrorMsg = e instanceof Error ? e.message : 'Streaming failed';
        handle.setError(turnErrorMsg);
      }
      if (activeTargetSessionId) {
        void fetchSessionDetail(activeTargetSessionId).then(applySessionDetail).catch(() => {});
      }
    } finally {
      if (activeTargetSessionId) {
        activeTurnMetaRef.current.delete(activeTargetSessionId);
      }
      if (!didAutoFailover) {
        const stopTrigger =
          activeTargetSessionId && turnGen > 0
            ? turnStopRegistryRef.current.consumeStop(activeTargetSessionId, turnGen)
            : null;
        const shouldPreserveForRecovery =
          !withdrawnBeforeDispatch &&
          !stopTrigger &&
          Boolean(activeTargetSessionId) &&
          (isAppUnloadingRef.current ||
            turnInterrupted ||
            (turnFailed && isTransientStreamDisconnectError(turnErrorMsg)));
        if (shouldPreserveForRecovery && activeTargetSessionId) {
          updateInFlightTurnCheckpoint(activeTargetSessionId, {
            interruptedReason: isAppUnloadingRef.current ? 'app_restart' : 'stream_interrupted',
          });
          markSessionInterrupted(activeTargetSessionId);
          setResumableBannerTick((n) => n + 1);
        } else {
          if (activeTargetSessionId && turnGen > 0 && !turnCompleted && !turnFailed) {
            turnStopRegistryRef.current.forgetWithdrawnStop(activeTargetSessionId, turnGen);
          }
          clearInFlightTurn(activeTargetSessionId);
          setResumableBannerTick((n) => n + 1);
        }
        setAutoResumeNotice(null);
        if (turnCompleted && !turnFailed && options?.failoverAttempted) setSessionError(activeTargetSessionId, null);
        handle.finish();
        if (activeTargetSessionId && shouldMarkSessionUnreadOnFinish(activeTargetSessionId, selectedIdRef.current)) {
          if (turnCompleted) markSessionUnread(activeTargetSessionId, 'completed');
          else if (turnFailed) markSessionUnread(activeTargetSessionId, 'error');
        }
        if (turnCompleted || turnFailed) {
          notifyTurnOutcome({ sessionId: activeTargetSessionId, title: sessionTitle, outcome: turnCompleted ? 'completed' : 'error', errorMessage: turnFailed ? turnErrorMsg : undefined });
        }
        if (turnCompleted && !turnFailed && injectedMemoryIds.length > 0) {
          void recordTurnMemoryFeedback(injectedMemoryIds, memoryApi.recordFeedback);
        }
        if (activeTargetSessionId) {
          const applied = latestTurnDetail ?? lastAppliedDetailRef.current;
          const lastAssistant =
            applied && applied.session.session.id === activeTargetSessionId
              ? [...applied.messages].reverse().find((m) => m.role === 'assistant')
              : undefined;
          let tokensThisTurn = 0;
          if (lastAssistant?.usageJson) {
            try {
              const parsed = JSON.parse(lastAssistant.usageJson) as {
                inputTokens?: number;
                outputTokens?: number;
              };
              tokensThisTurn = (Number(parsed.inputTokens) || 0) + (Number(parsed.outputTokens) || 0);
            } catch {
              // ignore malformed usage json
            }
          }
          if (tokensThisTurn > 0) {
            getCompactionStormTracker(activeTargetSessionId).recordOutputTokens(tokensThisTurn);
          }
          if (!withdrawnBeforeDispatch) {
            const turnEnd = classifyTurnEnd({
              completed: turnCompleted,
              interrupted: turnInterrupted,
              unloading: isAppUnloadingRef.current,
              stopTrigger,
              errorMessage: turnErrorMsg || null,
            });
            void sessionGoal.onTurnFinished({
              sessionId: activeTargetSessionId,
              origin: options?.goalOrigin === 'goal' ? 'goal' : 'user',
              assistantText: lastAssistant?.contentText ?? '',
              sawToolUse: turnSawToolUse,
              tokensThisTurn,
              errored: turnFailed,
              errorMessage: turnErrorMsg,
              aborted: handle.abortController.signal.aborted,
              turnEndOutcome: turnEnd.outcome,
              turnEndTrigger: turnEnd.trigger,
            });
          }
        }
      }
    }
    return true;
  };
  sendStreamRef.current = handleSendStream as typeof sendStreamRef.current;

  useEffect(() => {
    const onStorm = (ev: Event) => {
      const sid = (ev as CustomEvent<{ sessionId?: string }>).detail?.sessionId;
      if (sid) {
        void sessionGoal.onCompactionStorm?.(sid);
      }
    };
    window.addEventListener('mateone:compaction-storm', onStorm);
    return () => window.removeEventListener('mateone:compaction-storm', onStorm);
  }, [sessionGoal.onCompactionStorm]);

  const handleRegenerateMessage = async (
    assistantMsg: SessionMessage,
    prevUser: SessionMessage,
  ) => {
    if (!selectedId || streaming) return;
    await apiRequest(`/api/v1/sessions/${selectedId}/messages?fromSeq=${assistantMsg.seq}`, {
      method: 'DELETE',
    });
    const remaining = (detail?.messages ?? []).filter((item) => item.seq < assistantMsg.seq);
    setDetail((cur) => (cur ? { ...cur, messages: remaining } : cur));
    const priorBeforePrevUser = remaining.filter((item) => item.seq < prevUser.seq);
    await handleSendStream(prevUser.contentText ?? '', [], { skipUserPersistence: true, priorMessagesOverride: priorBeforePrevUser });
  };

  const handleRetryUnanswered = (prompt: string, nextSelection?: string, credOverride?: 'native' | 'bridge') => {
    if (nextSelection && nextSelection !== modelSelection) handleModelSelectionChange(nextSelection);
    const msgs = detail?.messages ?? [];
    const prior = msgs.length > 0 && msgs[msgs.length - 1].role === 'user' ? msgs.slice(0, -1) : msgs;
    const retryChips = attachedChips.length > 0 ? attachedChips : lastTurnChipsRef.current;
    setSessionError(selectedId, null);
    void handleSendStream(prompt, retryChips, { skipUserPersistence: true, priorMessagesOverride: prior, selectionOverride: nextSelection, credentialModeOverride: credOverride });
  };

  const focusComposerAtEnd = useCallback((text: string) => {
    setCaretPos(text.length);
    setTimeout(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(text.length, text.length);
      el.style.height = 'auto';
      el.style.height = `${Math.min(180, el.scrollHeight)}px`;
    }, 0);
  }, []);
  const handleQuote = useCallback((text: string) => { setQuotedText(text.trim()); focusComposerAtEnd(draft); }, [draft, focusComposerAtEnd]);
  const activeSuggestionRef = useRef<SuggestionDraftTracker>(createSuggestionDraftTracker());
  useEffect(() => {
    invalidateActiveSuggestion(activeSuggestionRef.current);
  }, [selectedId]);
  const handleEditMessage = useCallback(
    (text: string, extras?: { quoteText?: string | null; chips?: AttachedContextChip[] }) => {
      invalidateActiveSuggestion(activeSuggestionRef.current);
      setDraft(text);
      writeDraftStorage(selectedIdRef.current, text);
      if (extras?.quoteText !== undefined) {
        setQuotedText(extras.quoteText);
      }
      if (extras?.chips && extras.chips.length > 0) {
        setAttachedChips(extras.chips);
      }
      focusComposerAtEnd(text);
    },
    [focusComposerAtEnd],
  );

  const handleShareSession = useCallback(async () => {
    if (!selectedId) return;
    const share = await apiRequest<{ shareToken: string }>(`/api/v1/sessions/${selectedId}/shares`, {
      method: 'POST',
      body: JSON.stringify({ visibility: 'link' }),
    });
    const url = `${window.location.origin}/api/v1/shares/${share.shareToken}`;
    await copyTextToClipboard(url);
  }, [selectedId]);

  const {
    paletteIndex,
    setPaletteIndex,
    trigger,
    slashItems,
    atItems,
    handleAttachLocalFiles, handleAttachDroppedPaths, handleAttachPastedText, attachmentNotice, clearAttachmentNotice,
    handleSelectSlash,
    handleSelectAt,
    insertComposerChar,
  } = useWorkspacePaletteActions({
    draft, caretPos, setDraft, setCaretPos, setQuotedText, setAttachedChips, textareaRef,
    skills, bots, memories, mcpServers: skillMcp.mcpServers, liveMcpTools: skillMcp.liveMcpTools, liveMcpBaseUrl: skillMcp.liveMcpBaseUrl,
    paletteFiles, workspaceRoot, activeHarness, selectSession, setInspectorOpen, setInspectorTab, handleHandoff, onOpenHandoffModal: () => setHandoffModalOpen(true), onOpenWorkflowRunner: (q) => { setWorkflowRunnerQuery(q); setWorkflowRunnerOpen(true); }, handleSendStream: async (p, c) => { await handleSendStream(p, c); },
  });

  triggerActiveRef.current = trigger.kind !== 'none';
  const windowDragDepthRef = useRef(0);

  useEffect(() => {
    if (!draggingFiles) {
      windowDragDepthRef.current = 0;
    }
  }, [draggingFiles]);

  const resolveDropZoneFromClientY = useCallback((clientY?: number): 'preview' | 'attach' => {
    if (typeof clientY !== 'number' || !Number.isFinite(clientY)) return 'preview';
    const composerRect = textareaRef.current?.getBoundingClientRect();
    if (!composerRect) return 'preview';
    return clientY >= composerRect.top - 72 ? 'attach' : 'preview';
  }, []);

  const dropZoneRef = useRef<'preview' | 'attach'>('preview');
  dropZoneRef.current = dropZone;

  useEffect(() => {
    return installDesktopDragDropListener({
      priority: 'scoped',
      onEnter: (_paths, pos) => {
        setDraggingFiles(true);
        const dpr = window.devicePixelRatio || 1;
        setDropZone(pos ? resolveDropZoneFromClientY(pos.y / dpr) : 'preview');
      },
      onOver: (_paths, pos) => {
        if (!pos) return;
        const dpr = window.devicePixelRatio || 1;
        setDropZone(resolveDropZoneFromClientY(pos.y / dpr));
      },
      onLeave: () => {
        setDraggingFiles(false);
        setDropZone('preview');
      },
      onDrop: (paths, pos) => {
        const dpr = window.devicePixelRatio || 1;
        const zone = pos ? resolveDropZoneFromClientY(pos.y / dpr) : dropZoneRef.current;
        setDraggingFiles(false);
        setDropZone('preview');
        if (zone === 'attach') {
          void handleAttachDroppedPaths(paths);
        } else {
          void openDroppedPathsInCodeReader(paths);
        }
      },
    });
  }, [handleAttachDroppedPaths, resolveDropZoneFromClientY]);
  const collabPanels = useWorkspaceCollabPanels();
  const { rewindTarget, setRewindTarget, handleForkFromMessage, handleConfirmRewind, handleCommitInlineEdit } =
    useSessionBranching({
      selectedId,
      detail,
      streaming,
      locale,
      setDetail,
      selectSession,
      onRestoreDraft: handleEditMessage,
      onResendAfterRewind: (nextText, priorMessages, extras) =>
        handleSendStream(nextText, extras?.chips ?? [], {
          priorMessagesOverride: priorMessages,
          quoteOverride: extras?.quoteText,
        }),
      onSessionsMutated,
    });

  const turnQueue = useTurnQueue({
    sessionId: selectedId,
    streaming,
    onAbortActiveStream: () => {
      if (selectedId) {
        turnStopRegistryRef.current.noteStop(selectedId, 'steer');
        clearInFlightTurn(selectedId);
        setResumableBannerTick((n) => n + 1);
        publishGoalSessionIntervention(selectedId, 'steer');
      }
      stopSessionStream(selectedId, (tid) => void cancelLocalCliTurn(tid));
      arenaAbortRef.current?.abort();
    },
    onDispatchTurn: (entry) => {
      publishGoalSessionIntervention(selectedIdRef.current, 'queue_dispatch');
      return handleSendStream(entry.text, entry.chips, { quoteOverride: entry.quotedText });
    },
    onDispatchFailed: (_entry, reason) => {
      const baseMsg = isZh
        ? '排队/插话消息未能交给执行引擎，已放回队列顶部并暂停自动发送'
        : 'Queued/steered message was not delivered to the engine; restored to queue top and paused.';
      setSessionError(selectedIdRef.current, reason ? `${baseMsg} (${reason})` : baseMsg);
    },
  });

  const handleQueueWhileStreaming = useCallback(() => {
    if (!draft.trim() && attachedChips.length === 0 && !quotedText?.trim()) return;
    invalidateActiveSuggestion(activeSuggestionRef.current);
    turnQueue.enqueueTurn({ text: draft, chips: attachedChips, quotedText });
    setDraft('');
    writeDraftStorage(selectedId, '');
    setQuotedText(null);
    setAttachedChips([]);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  }, [draft, attachedChips, quotedText, selectedId, turnQueue]);

  const persistedMessages =
    detail && detail.session.session.id === selectedId ? detail.messages : [];
  const telemetrySummary = useMemo(
    () =>
      computeSessionTelemetry(
        persistedMessages,
        streaming ? { inputTokens: eng.liveUsage.inputTokens, outputTokens: eng.liveUsage.outputTokens, elapsedSec: streamElapsedSec, activeModelId: modelSelection } : undefined,
      ),
    [persistedMessages, streaming, eng.liveUsage, streamElapsedSec, modelSelection],
  );
  const hasActiveTurnOrCard = Boolean(
    optimisticUserText || streaming || arenaState || inlineSquad.run || inlineSetupCards.length > 0,
  );
  const loadedSessionId = detail?.session.session.id ?? null;
  const paneMode = resolveWorkspacePaneMode({
    selectedId,
    loadedSessionId,
    persistedMessageCount: persistedMessages.length,
    hasActiveTurnOrCard,
    loading: sessionLoading,
    loadError: sessionLoadError,
  });

  const handleDeleteEmptySession = useCallback(async () => {
    if (!selectedId || deletingEmptySession) return;
    setDeletingEmptySession(true);
    try {
      await apiRequest(`/api/v1/sessions/${selectedId}`, { method: 'DELETE' });
      const deletedId = selectedId;
      setDetail(null);
      setSelectedId(null);
      setSessionLoadError(null);
      setSessionLoading(false);
      setSessionError(deletedId, null);
      clearDraftStorage(deletedId);
      onSessionChange?.(null);
      onSessionsMutated?.();
    } catch (err) {
      setSessionLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingEmptySession(false);
    }
  }, [selectedId, deletingEmptySession, onSessionChange, onSessionsMutated, setSessionError]);

  const handleStartNewChatFromEmpty = useCallback(() => {
    setDetail(null);
    setSelectedId(null);
    setSessionLoadError(null);
    setSessionLoading(false);
    onSessionChange?.(null);
  }, [onSessionChange]);
  const companionRouteLabels = useMemo(
    () => buildCompanionRouteLabelsMap({ attachedChips, bots, modelSelection, cliHarnesses, cliPrefsMap, resolveRoute: resolveRouteForSelection, describeSelectionLabel }),
    [attachedChips, bots, modelSelection, cliHarnesses, cliPrefsMap, resolveRouteForSelection, describeSelectionLabel],
  );

  const activeBannerBot = useMemo(() => {
    const botChip = attachedChips.find((c) => c.type === 'bot');
    if (botChip) {
      const bid = botChip.key.startsWith('bot:') ? botChip.key.slice(4) : botChip.key;
      return bots.find((b) => b.id === bid || b.name === botChip.label) ?? null;
    }
    return findCompanionForSession(selectedId, bots);
  }, [attachedChips, bots, selectedId]);

  const suggestionSets = useMemo(() => buildSuggestionSets(t), [t]);
  const visibleSuggestions = suggestionSets[suggestionBatch % suggestionSets.length];

  const handleModelSelectionApplied = useCallback(
    (nextVal: string, prevVal: string) => {
      const msgs = detail?.session.session.id === selectedId ? detail.messages : [];
      const lastUserPrompt = [...msgs]
        .reverse()
        .find((m) => m.role === 'user' && m.contentText?.trim())
        ?.contentText?.trim();
      const action = shouldAutoRetryOnModelSwitch({
        previousSelection: prevVal,
        nextSelection: nextVal,
        streaming,
        errorText: chatError,
        hasHeldQueue: turnQueue.queueHeld && turnQueue.queue.length > 0,
        lastUserPrompt,
        isCompareMode: compareMode,
        stoppedBeforeDispatchNotice: t('stream.stoppedBeforeDispatchNotice'),
      });
      if (action === 'resume_held_queue') {
        setSessionError(selectedId, null);
        turnQueue.setQueueHeld(false);
      } else if (action === 'retry_failed_turn' && lastUserPrompt) {
        handleRetryUnanswered(lastUserPrompt, nextVal);
      }
    },
    [
      detail,
      selectedId,
      streaming,
      chatError,
      turnQueue,
      compareMode,
      t,
      setSessionError,
    ],
  );

  const activeBackgroundGoalCount = useMemo(() => {
    void goalRuntimeTick;
    const all = getTrackedSessionGoals();
    return Object.values(all).filter(
      (g) => g.status === 'active' && g.waitingSince == null && g.sessionId !== selectedId,
    ).length;
  }, [goalRuntimeTick, selectedId]);

  const pendingPermissionsCount = useMemo(
    () =>
      eng.permissionCards.filter(
        (c) => c.status === 'pending' || c.status === 'resolving',
      ).length,
    [eng.permissionCards],
  );

  const runtimeStatus = resolveComposerRuntimeStatus({
    streaming,
    stopping: effectiveStopping,
    reconnecting: streamStatus?.stage === 'retrying',
    pendingPermissionsCount,
    queuedCount: turnQueue.queue.length,
    queueHeld: turnQueue.queueHeld,
    activeBackgroundGoalCount,
  });

  const runtimeStatusNode =
    runtimeStatus.kind === 'none' ? null : (
      <div
        data-testid="composer-runtime-status"
        data-status-kind={runtimeStatus.kind}
        className="mb-1.5 flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px]"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color:
            runtimeStatus.kind === 'waiting_permission'
              ? '#d97706'
              : 'var(--mo-fg-secondary)',
        }}
      >
        {(runtimeStatus.kind === 'stopping' || runtimeStatus.kind === 'reconnecting') && (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
        )}
        <span className="truncate font-medium">
          {runtimeStatus.kind === 'stopping'
            ? t('runtimeStatus.stopping')
            : runtimeStatus.kind === 'reconnecting'
              ? t('runtimeStatus.reconnecting')
              : runtimeStatus.kind === 'waiting_permission'
                ? t('runtimeStatus.waitingPermission', { count: runtimeStatus.count ?? 1 })
                : runtimeStatus.kind === 'queued_waiting'
                  ? t('runtimeStatus.queuedWaiting', { count: runtimeStatus.count ?? 1 })
                  : t('runtimeStatus.backgroundGoal', { count: runtimeStatus.count ?? 1 })}
        </span>
      </div>
    );

  const renderComposerCard = (popoverPlacement: 'above' | 'below') => (
    <WorkspaceComposer
      popoverPlacement={popoverPlacement}
      t={t}
      isZh={isZh}
      trigger={trigger}
      slashItems={slashItems}
      atItems={atItems}
      paletteIndex={paletteIndex}
      setPaletteIndex={setPaletteIndex}
      onSelectSlash={handleSelectSlash}
      onSelectAt={handleSelectAt}
      draggingFiles={draggingFiles}
      onDraggingFilesChange={setDraggingFiles}
      onAttachLocalFiles={(files) => void handleAttachLocalFiles(files)}
      onAttachPastedText={handleAttachPastedText}
      attachmentNotice={attachmentNotice} onDismissAttachmentNotice={clearAttachmentNotice}
      quotedText={quotedText}
      onClearQuote={() => setQuotedText(null)}
      attachedChips={attachedChips}
      companionRouteLabels={companionRouteLabels}
      onRemoveChip={(key) => setAttachedChips((prev) => prev.filter((c) => c.key !== key))}
      textareaRef={textareaRef}
      draft={draft}
      onDraftChange={(val, caret) => {
        invalidateActiveSuggestion(activeSuggestionRef.current);
        setDraft(val);
        setCaretPos(caret);
      }}
      onCaretChange={setCaretPos}
      onSend={() => void handleSendStream()}
      onSteerWhileStreaming={() => {
        if (selectedId) {
          turnStopRegistryRef.current.noteStop(selectedId, 'steer');
          clearInFlightTurn(selectedId);
        }
        invalidateActiveSuggestion(activeSuggestionRef.current);
        turnQueue.enqueueAndSteerTurn({
          text: draft,
          chips: attachedChips,
          quotedText,
        });
        setDraft('');
        writeDraftStorage(selectedId, '');
        setCaretPos(0);
        setQuotedText(null);
        setAttachedChips([]);
      }}
      fileInputRef={fileInputRef}
      onInsertComposerChar={insertComposerChar}
      modelSelection={modelSelection}
      onModelSelectionChange={handleModelSelectionChange}
      onModelSelectionApplied={handleModelSelectionApplied}
      modelSourceOptions={modelSourceOptions}
      skills={skills} mcpServers={skillMcp.mcpServers} liveMcpTools={skillMcp.liveMcpTools}
      onOpenModelsSettings={onNavigateSection ? () => onNavigateSection('models') : undefined}
      onQuickCompareWith={(targetVal) => {
        if (targetVal && targetVal !== modelSelection) {
          setCompareMode(true);
          setCompareSelection(targetVal);
        }
      }}
      reasoningEffort={effortCtrl.effort}
      availableEfforts={effortCtrl.availableLevels}
      onReasoningEffortChange={effortCtrl.setEffort}
      compareMode={compareMode}
      onCompareModeChange={setCompareMode}
      compareSelection={compareSelection}
      onCompareSelectionChange={setCompareSelection}
      debateMode={debateMode}
      onTogglePkMode={togglePkMode}
      onToggleDebateMode={toggleDebateMode}
      judgeSelection={judgeSelection}
      onJudgeSelectionChange={setJudgeSelection}
      cliPermissionMode={cliPermissionMode}
      onSetCliPermissionMode={setCliPermissionMode}
      cliCredentialMode={cliCredentialMode}
      onSetCliCredentialMode={setCliCredentialMode}
      onSetCliPrefsMap={setCliPrefsMap}
      showCliOptions={showCliOptions}
      onSetShowCliOptions={setShowCliOptions}
      showCwdEditor={showCwdEditor}
      onSetShowCwdEditor={setShowCwdEditor}
      workspaceRoot={workspaceRoot}
      onWorkspaceRootChange={setWorkspaceRoot}
      streaming={streaming}
      stopping={effectiveStopping}
      onStopStream={() => {
        trackStop(sessionStopKey);
        if (selectedId) {
          turnStopRegistryRef.current.noteStop(selectedId, 'stop_button');
          clearInFlightTurn(selectedId);
          setResumableBannerTick((n) => n + 1);
        }
        sessionGoal.onUserStop();
        stopSessionStream(selectedId, (tid) => void cancelLocalCliTurn(tid));
        arenaAbortRef.current?.abort();
      }}
      onQueueWhileStreaming={handleQueueWhileStreaming}
      runtimeStatusNode={runtimeStatusNode}
      goalBannerNode={
        <GoalIndicator
          goal={sessionGoal.goal}
          isStreaming={streaming}
          hasScheduledTimer={sessionGoal.hasScheduledTimer}
          syncError={sessionGoal.syncError}
          pendingAction={sessionGoal.pendingAction}
          onDismissSyncError={sessionGoal.clearSyncError}
          onEdit={sessionGoal.openEditDialog}
          onPause={() => void sessionGoal.pauseGoal()}
          onResume={() => void sessionGoal.resumeGoal()}
          onClear={() => void sessionGoal.clearGoal()}
        />
      }
      queueBannerNode={
        <PendingQueuePanel
          queue={turnQueue.queue}
          queueHeld={turnQueue.queueHeld}
          steeringIds={turnQueue.steeringIds}
          isZh={isZh}
          onToggleHold={() => turnQueue.setQueueHeld((h) => !h)}
          onMove={turnQueue.moveQueuedTurn}
          onEdit={(id) => {
            const restored = turnQueue.editQueuedTurn(id);
            if (!restored) return;
            const plan = planQueuedTurnEdit({
              currentDraft: draft,
              currentChips: attachedChips,
              currentQuote: quotedText,
              restored,
            });
            if (plan.stashCurrentEntry) {
              turnQueue.enqueueTurn(plan.stashCurrentEntry);
              turnQueue.setQueueHeld(true);
            }
            setDraft(plan.nextDraft);
            invalidateActiveSuggestion(activeSuggestionRef.current);
            writeDraftStorage(selectedIdRef.current, plan.nextDraft);
            setAttachedChips(plan.nextChips);
            setQuotedText(plan.nextQuote);
            focusComposerAtEnd(plan.nextDraft);
          }}
          onSteer={turnQueue.steerQueuedTurn}
          onMergeWithNext={turnQueue.mergeQueuedTurnWithNext}
          onMergeAll={turnQueue.mergeAllQueuedTurns}
          onRemove={turnQueue.removeQueuedTurn}
          onClear={turnQueue.clearQueue}
        />
      }
      activeCliTurnIdRef={activeCliTurnIdRef}
      abortRef={arenaAbortRef}
    />
  );

  const renderChatErrorBanner = (errText: string) => (
    <WorkspaceErrorBanner errText={errText} isZh={isZh} activeHarness={activeHarness} cliHarnesses={cliHarnesses} resolvedCliKind={resolveRouteForSelection(modelSelection).cliHarnessKind} copiedLoginCmd={copiedLoginCmd} onCopiedLoginCmdChange={setCopiedLoginCmd} onSetCliCredentialMode={setCliCredentialMode} onSetCliPrefsMap={setCliPrefsMap} onClearError={() => setSessionError(selectedId, null)} messages={detail?.messages ?? []} streaming={streaming} modelSelection={modelSelection} modelSourceOptions={modelSourceOptions} onRetryPrompt={(prompt, credOverride) => handleRetryUnanswered(prompt, undefined, credOverride)} onRetryWithModel={(prompt, sel) => handleRetryUnanswered(prompt, sel)} onEditPrompt={handleEditMessage} />
  );

  const sessionTitle =
    selectedId && detail?.session.session.id === selectedId
      ? detail.session.session.title
      : null;

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      <WorkspaceHeaderBar
        t={t}
        onOpenMobileMenu={onOpenMobileMenu}
        desktopSidebarCollapsed={desktopSidebarCollapsed}
        onToggleDesktopSidebar={onToggleDesktopSidebar}
        sessionTitle={sessionTitle}
        activeHarness={activeHarness}
        onHandoff={(next) => void handleHandoff(next)}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
        telemetrySummary={telemetrySummary}
        onOpenMonitor={() => { setInspectorOpen(true); setInspectorTab('monitor'); }}
        onOpenInputHandoff={() => collabPanels.setHandoffOpen(true)}
        onOpenContinueHandoff={selectedId && persistedMessages.length > 0 ? () => setHandoffModalOpen(true) : undefined}
        hasCompanion={Boolean(activeBannerBot)}
        hasMessages={persistedMessages.length > 0}
        glanceOpen={collabPanels.glanceOpen}
        onToggleGlance={collabPanels.toggleGlance}
      />
      <div className="flex min-h-0 flex-1 overflow-hidden">
      <section
        className="relative flex min-w-0 flex-1 flex-col"
        onDragEnter={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            windowDragDepthRef.current += 1;
            setDraggingFiles(true);
            setDropZone(resolveDropZoneFromClientY(e.clientY));
          }
        }}
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            setDraggingFiles(true);
            setDropZone(resolveDropZoneFromClientY(e.clientY));
          }
        }}
        onDragLeave={() => {
          windowDragDepthRef.current = Math.max(0, windowDragDepthRef.current - 1);
          if (windowDragDepthRef.current === 0) {
            setDraggingFiles(false);
            setDropZone('preview');
          }
        }}
        onDrop={(e) => {
          if (e.defaultPrevented) {
            windowDragDepthRef.current = 0;
            setDraggingFiles(false);
            setDropZone('preview');
            return;
          }
          if (e.dataTransfer?.files?.length) {
            e.preventDefault();
            const zone = resolveDropZoneFromClientY(e.clientY);
            windowDragDepthRef.current = 0;
            setDraggingFiles(false);
            setDropZone('preview');
            if (zone === 'attach') {
              void handleAttachLocalFiles(e.dataTransfer.files);
            } else {
              void openHtml5FilesInCodeReader(e.dataTransfer.files);
            }
          } else {
            windowDragDepthRef.current = 0;
            setDraggingFiles(false);
            setDropZone('preview');
          }
        }}
      >
        {draggingFiles && (
          <div
            data-testid="workspace-window-drop-overlay"
            className="pointer-events-none absolute inset-3 z-40 flex flex-col gap-3"
          >
            <div
              data-testid="chat-drop-zone-preview"
              className="flex flex-1 items-center justify-center rounded-2xl border-2 border-dashed backdrop-blur-[2px] transition-colors"
              style={{
                borderColor:
                  dropZone === 'preview'
                    ? 'var(--mo-tone-accent-icon)'
                    : 'var(--mo-tone-accent-border)',
                backgroundColor:
                  dropZone === 'preview'
                    ? 'color-mix(in srgb, var(--mo-tone-accent-bg) 82%, transparent)'
                    : 'color-mix(in srgb, var(--mo-bg-surface) 55%, transparent)',
              }}
            >
              <div
                className="rounded-full border px-4 py-2 text-xs font-semibold shadow-sm"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor:
                    dropZone === 'preview'
                      ? 'var(--mo-tone-accent-border)'
                      : 'var(--mo-border-default)',
                  color:
                    dropZone === 'preview'
                      ? 'var(--mo-tone-accent-fg)'
                      : 'var(--mo-fg-primary)',
                }}
              >
                {t('dropOpen.chatPreviewZone')}
              </div>
            </div>
            <div
              data-testid="chat-drop-zone-attach"
              className="flex h-28 shrink-0 items-center justify-center rounded-2xl border-2 border-dashed backdrop-blur-[2px] transition-colors"
              style={{
                borderColor:
                  dropZone === 'attach'
                    ? 'var(--mo-tone-success-icon)'
                    : 'var(--mo-tone-success-border)',
                backgroundColor:
                  dropZone === 'attach'
                    ? 'color-mix(in srgb, var(--mo-tone-success-bg) 82%, transparent)'
                    : 'color-mix(in srgb, var(--mo-bg-surface) 55%, transparent)',
              }}
            >
              <div
                className="rounded-full border px-4 py-2 text-xs font-semibold shadow-sm"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor:
                    dropZone === 'attach'
                      ? 'var(--mo-tone-success-border)'
                      : 'var(--mo-border-default)',
                  color:
                    dropZone === 'attach'
                      ? 'var(--mo-tone-success-fg)'
                      : 'var(--mo-fg-primary)',
                }}
              >
                {t('dropOpen.chatAttachZone')}
              </div>
            </div>
          </div>
        )}

        {(() => {
          void resumableBannerTick;
          const otherResumable = listResumableInFlightTurns().filter(
            (r) => r.sessionId !== selectedId,
          );
          if (otherResumable.length === 0) return null;
          const first = otherResumable[0];
          const label = first.sessionTitle?.trim() || first.prompt.slice(0, 48);
          return (
            <div
              data-testid="other-resumable-turns-banner"
              className="mx-auto mb-2 mt-2 flex w-full max-w-3xl shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs"
              style={{ color: 'var(--mo-fg-primary)' }}
            >
              <span className="min-w-0 truncate">
                {otherResumable.length > 1
                  ? `检测到 ${otherResumable.length} 个未完成任务待继续：${label}`
                  : `检测到 1 个未完成任务待继续：${label}`}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => selectSession(first.sessionId)}
                  className="mo-hover cursor-pointer rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium"
                >
                  切换并继续
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dismissResumableTurn(first.sessionId);
                    setResumableBannerTick((n) => n + 1);
                  }}
                  className="cursor-pointer text-[11px] opacity-75 hover:opacity-100"
                >
                  忽略
                </button>
                {otherResumable.length > 1 && (
                  <button
                    type="button"
                    data-testid="other-resumable-dismiss-all"
                    onClick={() => {
                      dismissAllResumableTurns();
                      setResumableBannerTick((n) => n + 1);
                    }}
                    className="cursor-pointer text-[11px] opacity-75 hover:opacity-100"
                  >
                    全部忽略
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {paneMode === 'welcome' ? (
          <WorkspaceWelcomeHero
            t={t}
            isZh={isZh}
            companionBannerNode={
              activeBannerBot ? (
                <CompanionChatBanner
                  bot={activeBannerBot} allBots={bots}
                  isZh={isZh}
                  resolvedRouteLabel={companionRouteLabels?.[`bot:${activeBannerBot.id}`] ?? null}
                  activeSessionId={selectedId}
                  onSelectSession={(sid) => { if (sid) { onOpenSession?.(sid); } else { setSelectedId(null); onSessionChange?.(null); } }}
                  onSessionsMutated={onSessionsMutated}
                  onPickStarter={(prompt) => void handleSendStream(prompt)}
                  onOpenSettings={onOpenBotSettings}
                  onOpenGlance={collabPanels.toggleGlance}
                  onOpenInputHandoff={() => collabPanels.setHandoffOpen(true)}
                />
              ) : null
            }
            composerNode={renderComposerCard('below')}
            chatError={chatError}
            errorBannerNode={chatError ? renderChatErrorBanner(chatError) : null}
            visibleSuggestions={visibleSuggestions}
            onPickSuggestion={(prompt) => {
              const merged = mergeSuggestionIntoDraft(draft, prompt, activeSuggestionRef.current);
              if (merged.shouldAutoSend) {
                void handleSendStream(merged.nextDraft);
              } else {
                setDraft(merged.nextDraft);
                writeDraftStorage(selectedIdRef.current, merged.nextDraft);
                focusComposerAtEnd(merged.nextDraft);
              }
            }}
            onFocusConnectCommand={() => {
              invalidateActiveSuggestion(activeSuggestionRef.current);
              setDraft('/connect ');
              focusComposerAtEnd('/connect ');
            }}
            onShuffleSuggestions={() => setSuggestionBatch((n) => n + 1)}
          />
        ) : paneMode !== 'stream' ? (
          <EmptySessionDetailView
            mode={paneMode}
            session={detail && detail.session.session.id === selectedId ? detail.session.session : null}
            error={sessionLoadError}
            deleting={deletingEmptySession}
            composerNode={renderComposerCard('above')}
            errorBannerNode={chatError ? renderChatErrorBanner(chatError) : null}
            onRetry={() => {
              if (!selectedId) return;
              void loadDetail(selectedId, { syncWorkspace: true }).catch(() => {});
            }}
            onPrefillTitle={(title) => {
              invalidateActiveSuggestion(activeSuggestionRef.current);
              setDraft(title);
              focusComposerAtEnd(title);
            }}
            onDeleteSession={() => void handleDeleteEmptySession()}
            onNewChat={handleStartNewChatFromEmpty}
          />
        ) : (
          <WorkspaceMessageStream
            scrollContainerRef={scrollContainerRef}
            bottomRef={bottomRef}
            userPinnedBottomRef={userPinnedBottomRef}
            showScrollBottom={showScrollBottom}
            setShowScrollBottom={setShowScrollBottom}
            persistedMessages={persistedMessages}
            arenaState={arenaState}
            inlineSquadNode={inlineSquad.run ? <InlineSquadCard run={inlineSquad.run} onCancel={inlineSquad.cancel} onDismiss={inlineSquad.dismiss} onFollowUp={(p) => { setDraft(p); focusComposerAtEnd(p); }} /> : null}
            inlineSetupCards={inlineSetupCards}
            optimisticUserText={optimisticUserText}
            streaming={streaming}
            streamingCompanionName={streamingCompanionName}
            attachedChips={attachedChips}
            selectedCompanion={selectedCompanion}
            bots={bots}
            cliTools={cliTools}
            liveToolTimelineNode={cliTools.length > 0 ? <LiveToolTimeline tools={cliTools} processNotes={cliProcessNotes} isZh={isZh} /> : null}
            renderArenaToolTimeline={(tools) => <LiveToolTimeline tools={tools} isZh={isZh} compact />}
            cliThinking={cliThinking}
            streamBuffer={streamBuffer}
            streamStatus={streamStatus}
            streamElapsedSec={streamElapsedSec}
            livePermissionNode={
              eng.permissionCards.length > 0 ? (
                <div className="space-y-2">
                  {eng.permissionCards.map((entry) => (
                    <TurnPermissionCard
                      key={entry.requestId}
                      entry={entry}
                      t={t}
                      onResolve={(id, dec, opt) => void eng.handleResolvePermission(id, dec, opt)}
                    />
                  ))}
                </div>
              ) : null
            }
            liveUsage={eng.liveUsage}
            turnChangeSets={eng.turnChangeSets}
            onRevertChangeSet={eng.handleRevertTurnChangeSet}
            onReapplyChangeSet={eng.handleReapplyTurnChangeSet}
            onInspectChangeSetDiff={(cs) => { setHasInspectedChangeSet(Boolean(cs)); eng.setInspectedChangeSet(cs ?? null); setInspectorOpen(true); setInspectorTab('diff'); }}
            chatError={chatError}
            errorBannerNode={chatError ? renderChatErrorBanner(chatError) : null}
            composerNode={renderComposerCard('above')}
            isZh={isZh}
            t={t}
            selectedId={selectedId}
            modelSelection={modelSelection}
            modelSourceOptions={modelSourceOptions}
            detectedCliModels={detectedCliModels}
            onSetModelSelection={handleModelSelectionChange}
            onRetryUnanswered={handleRetryUnanswered}
            onClearError={() => setSessionError(selectedId, null)}
            onInspectAttachment={(kind, label, meta) => {
              if (kind === 'attached-file') {
                void openAttachedFileInCodeReader({
                  name: label,
                  path: meta?.path,
                  content: meta?.content,
                });
                return;
              }
              setInspectorOpen(true);
              if (kind === 'git-diff') {
                setInspectorTab('diff');
              } else {
                setInspectorTab('files');
                void handleOpenFile(label);
              }
            }}
            onQuote={handleQuote}
            onEditMessage={handleEditMessage}
            onCommitInlineEdit={handleCommitInlineEdit}
            onContinueInterrupted={() => void handleSendStream(t('stream.continueInterruptedPrompt'))}
            onQuickSendPrompt={(prompt) => handleSendStream(prompt)}
            onRegenerateMessage={(assistantMsg, prevUser) => void handleRegenerateMessage(assistantMsg, prevUser)}
            onShareSession={handleShareSession}
            onNavigateSection={onNavigateSection}
            onRetryArenaSlots={(sides) => void handleRetryArenaSlots(sides)}
            onDismissArena={() => setArenaState(null)}
            onAdoptArenaWinner={(side) => void handleAdoptArenaWinner(side)}
            onStartDebate={(jSel) => void handleStartDebate(undefined, jSel)}
            onAdoptConsensus={() => void handleAdoptConsensus()}
            judgeSelection={judgeSelection}
            onDismissSetupCard={(cardId) => setInlineSetupCards((prev) => prev.filter((c) => c.id !== cardId))}
            onEditSetupField={(cardId, fieldKey, val) => setInlineSetupCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, editedValues: { ...c.editedValues, [fieldKey]: val } } : c)))}
            onExecuteSetupCard={(cardId) => void handleExecuteInlineSetupCard(cardId)}
            onStartCompanionChat={onStartCompanionChat}
            onOpenSession={onOpenSession}
            onSessionsMutated={onSessionsMutated}
            onForkFromMessage={(msg) => void handleForkFromMessage(msg)}
            onRewindToMessage={(msg) => setRewindTarget(msg)}
            onStartThreadFromMessage={(msg) => void collabPanels.openThread(selectedId, msg)}
          />
        )}
        {autoResumeNotice && (
          <div
            data-testid="auto-resume-notice"
            className="mx-auto mb-2 mt-1 flex w-full max-w-3xl shrink-0 items-center justify-between gap-2 rounded-xl border border-blue-500/35 bg-blue-500/10 px-3.5 py-2 text-xs text-blue-600 dark:text-blue-300"
          >
            <span>{autoResumeNotice}</span>
            <button
              type="button"
              onClick={() => setAutoResumeNotice(null)}
              className="cursor-pointer opacity-75 hover:opacity-100"
            >
              关闭
            </button>
          </div>
        )}
      </section>

      {rewindTarget && (
        <Suspense fallback={null}>
          <RewindConfirmModal open={Boolean(rewindTarget)} removedCount={rewindTarget ? persistedMessages.filter((m) => m.seq >= rewindTarget.seq).length : 0} targetMessage={rewindTarget} removedMessages={rewindTarget ? persistedMessages.filter((m) => m.seq >= rewindTarget.seq) : []} isZh={isZh} onClose={() => setRewindTarget(null)} onConfirm={() => void handleConfirmRewind()} />
        </Suspense>
      )}

      <WorkspaceCollabOverlays
        isZh={isZh}
        sessionId={selectedId}
        activeHarness={activeHarness}
        workspaceRoot={workspaceRoot}
        cliHarnesses={cliHarnesses}
        cliPrefsMap={cliPrefsMap}
        localModels={localModels}
        companionBotId={activeBannerBot?.id ?? null}
        companionBotName={activeBannerBot?.name ?? 'Companion'}
        panels={collabPanels}
        onQuoteTodo={handleQuote}
        onOpenSession={onOpenSession}
      />

      {inspectorOpen && (
        <Suspense fallback={null}>
        <WorkspaceInspectorDrawer
          t={t}
          isZh={isZh} inspectorTab={inspectorTab} onTabChange={setInspectorTab}
          execPlane={execPlane} workspaceRoot={workspaceRoot} onWorkspaceRootChange={setWorkspaceRoot}
          fileFilter={fileFilter} onFileFilterChange={setFileFilter} onRefreshFiles={() => void refreshFilesAndSelected()}
          filesError={filesError} filteredFiles={filteredFiles} selectedFile={selectedFile}
          onOpenFile={(rel) => void handleOpenFile(rel)} diffStaged={diffStaged} onSetDiffStaged={setDiffStaged}
          onRefreshDiff={() => void loadGitDiff(diffStaged)}
          gitContext={gitContext} inspectedChangeSet={eng.inspectedChangeSet} onClearInspectedChangeSet={() => { setHasInspectedChangeSet(false); eng.setInspectedChangeSet(null); }}
          diffError={diffError}
          diffResult={diffResult}
          termCmd={termCmd}
          onTermCmdChange={setTermCmd}
          termRunning={termRunning}
          onRunCommand={(cmdOverride) => void handleRunCommand(cmdOverride)}
          termError={termError}
          termOutput={termOutput}
          worktrees={eng.worktrees}
          worktreeBusy={eng.worktreeBusy}
          worktreeError={eng.worktreeError}
          pendingForceCleanup={eng.pendingForceCleanup}
          onCancelForceCleanup={() => eng.setPendingForceCleanup(null)}
          onCleanupWorktree={(p, f) => void eng.handleCleanupWorktree(p, f)}
          onIsolateWorktree={() => void eng.handleIsolateWorktree(sessionTitle)}
          telemetry={telemetrySummary}
          resourceSnapshot={eng.resourceSnapshot}
          resourceLoading={eng.resourceLoading}
          resourceError={eng.resourceError}
          evictNotice={eng.evictNotice}
          onRefreshResources={() => void eng.refreshResources()}
          onEvictPools={() => void eng.handleEvictPools()}
          onStopTurn={(tid) => void eng.handleCancelTurnFromMonitor(tid)}
          streaming={streaming}
          onSendDiffFeedback={(prompt, autoSend) => {
            if (autoSend && !streaming) void handleSendStream(prompt);
            else if (autoSend && streaming) turnQueue.enqueueTurn({ text: prompt, chips: [], quotedText: null });
            else setDraft((cur) => (cur.trim() ? `${cur}\n\n${prompt}` : prompt));
          }}
        />
        </Suspense>
      )}
      <WorkspaceTrustModal {...trustGate.modalProps} />
      {sessionGoal.dialogOpen && (
        <Suspense fallback={null}>
          <GoalDialog
            open={sessionGoal.dialogOpen}
            mode={sessionGoal.dialogMode}
            initialObjective={sessionGoal.dialogInitialObjective}
            editingGoal={sessionGoal.goal}
            onClose={() => sessionGoal.setDialogOpen(false)}
            onSubmit={async (obj, limits) => {
              if (sessionGoal.dialogMode === 'edit') {
                await sessionGoal.updateGoal(obj, limits);
              } else {
                await sessionGoal.startGoal(obj, limits);
              }
            }}
          />
        </Suspense>
      )}
      {workflowRunnerOpen && (
        <Suspense fallback={null}>
          <WorkflowRunnerModal
            open={workflowRunnerOpen}
            onClose={() => setWorkflowRunnerOpen(false)}
            workspaceRoot={workspaceRoot}
            initialQuery={workflowRunnerQuery}
            onHandoffToChat={(prompt) => {
              const merged = mergeSuggestionIntoDraft(draft, prompt, activeSuggestionRef.current);
              setDraft(merged.nextDraft);
              writeDraftStorage(selectedIdRef.current, merged.nextDraft);
              focusComposerAtEnd(merged.nextDraft);
            }}
          />
        </Suspense>
      )}
      {dbDrawerOpen && (
        <Suspense fallback={null}>
          <DatabaseConnectorDrawer
            open={dbDrawerOpen}
            initialTab={dbDrawerTab}
            initialConnectionId={dbDrawerConnId}
            initialSql={dbDrawerInitialSql}
            workspaceRoot={workspaceRoot}
            onClose={() => {
              setDbDrawerOpen(false);
              setDbDrawerInitialSql(undefined);
            }}
            onAttachToChat={(prompt) => {
              invalidateActiveSuggestion(activeSuggestionRef.current);
              setDraft(prompt);
              writeDraftStorage(selectedIdRef.current, prompt);
              focusComposerAtEnd(prompt);
            }}
          />
        </Suspense>
      )}
      {handoffModalOpen && (
        <Suspense fallback={null}>
          <SessionHandoffModal
            open={handoffModalOpen} sessionId={selectedId} sessionTitle={sessionTitle} currentHarness={activeHarness} workingDir={workspaceRoot} messages={persistedMessages} cliHarnesses={cliHarnesses} cliPrefsMap={cliPrefsMap}
            onClose={() => setHandoffModalOpen(false)}
            onSwitchInPlace={(next) => { void handleHandoff(next); setHandoffModalOpen(false); }}
            onCreateContinuedSession={(created, seedPrompt) => { onSessionsMutated?.(); selectSession(created.session.id); setDraft(seedPrompt); writeDraftStorage(created.session.id, seedPrompt); }}
          />
        </Suspense>
      )}
      </div>
    </div>
  );
}
