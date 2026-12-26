import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../../lib/api';
import { copyTextToClipboard } from '../../lib/clipboard';
import { CONNECTION_CHANGED_EVENT, getConnectionConfig } from '../../lib/connection';
import { cancelLocalCliTurn, discoverLocalModelsDualPlane, fetchWorkspaceTree, probeLocalServices, type LocalCliHarnessInfo } from '../../lib/localRuntime';
import { markSessionUnread, shouldMarkSessionUnreadOnFinish } from '../../components/sidebarUnread';
import { memoryApi, buildScopedMemoryContextBlock } from '../../lib/localMemoryStore';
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
import { handleContextResetCommand, sliceMessagesAfterReset } from '../bots/companionUxStore';
import { buildCompanionRouteLabelsMap, resolveActiveCompanions, resolveCompanionExecution, stripCompanionXmlTags } from './companionExecution';
import { WorkspaceCollabOverlays, useWorkspaceCollabPanels } from './WorkspaceCollabOverlays';
import { SessionHandoffModal } from './SessionHandoffModal';
import { WorkspaceTrustModal } from './WorkspaceTrustModal';
import { useWorkspaceNotifications } from './useWorkspaceNotifications';
import { useWorkspaceTrustGate } from './useWorkspaceTrustGate';
import { CompanionChatBanner } from './CompanionChatBanner';
import { RewindConfirmModal } from './RewindConfirmModal';
import { WorkspaceComposer } from './WorkspaceComposer';
import { WorkspaceErrorBanner } from './WorkspaceErrorBanner';
import { WorkspaceHeaderBar, WorkspaceWelcomeHero } from './WorkspaceHeaderBar';
import { WorkspaceInspectorDrawer } from './WorkspaceInspectorDrawer';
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
import { useReasoningEffort } from './ComposerEffortControl';
import { PendingQueuePanel } from './PendingQueuePanel';
import { TurnPermissionCard } from './TurnPermissionCard';
import { useInlineSetupCards } from './useInlineSetupCards';
import { InlineSquadCard } from './InlineSquadCard';
import { useInlineSquad } from './useInlineSquad';
import { useStreamBuffer, type SessionStreamHandle } from './useStreamBuffer';
import { migrateSessionQueueBucket, useTurnQueue } from './useTurnQueue';
import { useWorkspaceEngineering } from './useWorkspaceEngineering';
import { resolveLiveWorkspaceRoot, useWorkspaceInspector } from './useWorkspaceInspector';
import { extractProjectWorktreeInfo } from '../projects/projectsStore';
import { useWorkspaceArena } from './useWorkspaceArena';
import { useWorkspacePaletteActions } from './useWorkspacePaletteActions';
import { useWorkspaceShortcuts } from './useWorkspaceShortcuts';
import { resolveFailoverRetryTarget } from './quotaFailover';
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
  onOpenOrcaTeam,
  onSessionChange,
}: {
  initialSessionId?: string | null;
  newChatNonce?: number;
  prefillDraft?: { text: string; nonce: number } | null;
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
  onOpenOrcaTeam?: (params: { teamId?: string; newTitle?: string; sessionId?: string | null }) => void;
  onSessionChange?: (sessionId: string | null) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';

  // Layout panels
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [suggestionBatch, setSuggestionBatch] = useState(0);

  // Session & model state
  const [selectedId, setSelectedId] = useState<string | null>(initialSessionId);
  const [detail, setDetail] = useState<SessionDetailView | null>(null);
  const [providers, setProviders] = useState<CustomProviderOption[]>([]);
  const [localModels, setLocalModels] = useState<DiscoveredLocalModel[]>([]);
  const [cloudModels, setCloudModels] = useState<ManagedCloudModelView[]>([]);
  const [wallet, setWallet] = useState<AccountWalletView | null>(null);
  const [cliHarnesses, setCliHarnesses] = useState<LocalCliHarnessInfo[]>([]);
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
  const [cliPermissionMode, setCliPermissionMode] = useState<'default' | 'plan' | 'acceptEdits'>(
    () => readSavedPermissionMode(),
  );
  const [cliCredentialMode, setCliCredentialMode] = useState<'native' | 'bridge'>('native');
  const [handoffModalOpen, setHandoffModalOpen] = useState(false);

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
  const inlineSquad = useInlineSquad({ cliHarnesses, cliPrefsMap, localModels, workspaceRoot, isZh, locale });
  const [copiedLoginCmd, setCopiedLoginCmd] = useState(false);

  const {
    streaming,
    streamingCompanionName,
    optimisticUserText,
    streamBuffer,
    cliThinking,
    cliTools, cliProcessNotes,
    streamElapsedSec,
    chatError,
    beginSessionStream,
    stopSessionStream,
    setSessionError,
    clearPendingNewSessionView,
  } = useStreamBuffer(selectedId);

  const arenaAbortRef = useRef<AbortController | null>(null); const activeCliTurnIdRef = useRef<string | null>(null);
  const arenaHandleRef = useRef<SessionStreamHandle | null>(null); const externalCliSessionRef = useRef<Record<string, string>>({});
  const lastTurnChipsRef = useRef<AttachedContextChip[]>([]); const skipNextDetailLoadRef = useRef(false);
  const selectedIdRef = useRef<string | null>(selectedId); selectedIdRef.current = selectedId;
  const onSessionChangeRef = useRef(onSessionChange); onSessionChangeRef.current = onSessionChange;
  const setSessionErrorRef = useRef(setSessionError); setSessionErrorRef.current = setSessionError;
  const lastWsSyncedSidRef = useRef<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const userPinnedBottomRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const triggerActiveRef = useRef(false);
  useWorkspaceShortcuts({
    streaming,
    triggerActiveRef,
    onToggleInspector: () => setInspectorOpen((v) => !v),
    onStopStream: () => { stopSessionStream(selectedId, (tid) => void cancelLocalCliTurn(tid)); arenaAbortRef.current?.abort(); },
  });

  // Right Inspector state
  const {
    inspectorTab,
    setInspectorTab,
    fileFilter,
    setFileFilter,
    selectedFile,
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

  const resetToFreshChat = useCallback(() => {
    clearPendingNewSessionView();
    selectedIdRef.current = null;
    setSelectedId(null);
    setDetail(null);
    setDraft(readDraftStorage(null));
    setQuotedText(null);
    setAttachedChips([]);
    resetArenaRef.current();
    setInlineSetupCards([]);
    setShowCliOptions(false);
    setShowCwdEditor(false);
    setModelSelection(readModelSelectionStorage(null));
    setActiveHarness(readSavedHarness());
  }, [clearPendingNewSessionView]);

  // Sync external initialSessionId (e.g. from URL ?session= or clicking "⊕ 新建")
  useEffect(() => {
    const nextId = initialSessionId ?? null;
    if (!nextId) {
      resetToFreshChat();
      return;
    }
    if (nextId === selectedIdRef.current) return;
    setSelectedId(nextId);
    setDraft(readDraftStorage(nextId));
    setModelSelection(readModelSelectionStorage(nextId));
    setQuotedText(null);
    setAttachedChips([]);
    clearArenaOnlyRef.current();
    setInlineSetupCards([]);
    setShowCliOptions(false);
  }, [initialSessionId, resetToFreshChat]);

  useEffect(() => {
    if (newChatNonce > 0) {
      resetToFreshChat();
    }
  }, [newChatNonce, resetToFreshChat]);

  useEffect(() => {
    if (!prefillDraft || !prefillDraft.text) return;
    setDraft(prefillDraft.text);
    setCaretPos(prefillDraft.text.length);
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 30);
  }, [prefillDraft]);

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

  const loadModelsAndPalettes = useCallback(async () => {
    const cat = await apiRequest<CatalogSummary>('/api/v1/models/catalog');
    const extraEps = readCustomLocalEndpoints(cat.customProviders ?? []);
    const [disc, mcm, w, localProbe, skillList, botList, memList] = await Promise.all([
      discoverLocalModelsDualPlane(undefined, extraEps.length > 0 ? extraEps : undefined)
        .then((r) => r.report)
        .catch(() => ({ models: [] })),
      apiRequest<ManagedCloudModelView[]>('/api/v1/billing/managed-models').catch(() => []),
      apiRequest<AccountWalletView>('/api/v1/billing/wallet').catch(() => null),
      probeLocalServices().catch(() => ({ services: [], harnesses: [], desktop: null })),
      apiRequest<SkillSummary[]>('/api/v1/skills').catch(() => []),
      apiRequest<BotSummary[]>('/api/v1/bots').catch(() => []),
      memoryApi.list().catch(() => []),
    ]);
    setProviders((cat.customProviders ?? []).filter((p) => p.enabled));
    setLocalModels(disc.models ?? []);
    setCloudModels(mcm.filter((m) => m.enabled));
    setWallet(w);
    setCliHarnesses((prev) =>
      localProbe.harnesses && localProbe.harnesses.length > 0 ? localProbe.harnesses : prev,
    );
    setSkills(skillList); setBots(botList); setMemories(memList);
    void skillMcp.loadMcpCatalog();
  }, [skillMcp.loadMcpCatalog]);

  useEffect(() => {
    if (!workspaceRoot.trim() || workspaceRoot.trim() === '.') { setPaletteFiles([]); return; }
    fetchWorkspaceTree(workspaceRoot, 4, 250)
      .then(({ entries, plane }) => {
        setExecPlane(plane);
        setPaletteFiles(entries.filter((e) => !e.isDir));
      })
      .catch(() => setPaletteFiles([]));
  }, [workspaceRoot]);

  const fetchSessionDetail = useCallback(async (id: string) => {
    return apiRequest<SessionDetailView>(`/api/v1/sessions/${id}`);
  }, []);

  const applySessionDetail = useCallback((d: SessionDetailView, opts?: { syncWorkspace?: boolean }) => {
    if (!selectedIdRef.current || d.session.session.id !== selectedIdRef.current) return;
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
      const d = await fetchSessionDetail(id);
      applySessionDetail(d, opts);
    },
    [fetchSessionDetail, applySessionDetail],
  );

  useEffect(() => {
    void loadModelsAndPalettes();
    const syncBots = () => { void apiRequest<BotSummary[]>('/api/v1/bots').then(setBots).catch(() => {}); };
    window.addEventListener('mateone:bots-updated', syncBots);
    return () => window.removeEventListener('mateone:bots-updated', syncBots);
  }, [loadModelsAndPalettes]);

  useEffect(() => {
    let cancelled = false;
    const retryProbe = () => {
      void probeLocalServices()
        .then((report) => {
          if (!cancelled && report.harnesses && report.harnesses.length > 0) {
            setCliHarnesses(report.harnesses);
          }
        })
        .catch(() => {
          // ignore transient probe error
        });
    };

    const timer =
      cliHarnesses.length === 0 ? window.setTimeout(retryProbe, 2500) : null;
    const onRefreshIfEmpty = () => {
      if (cliHarnesses.length === 0) {
        retryProbe();
      }
    };
    window.addEventListener('focus', onRefreshIfEmpty);
    window.addEventListener(CONNECTION_CHANGED_EVENT, onRefreshIfEmpty);
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
      window.removeEventListener('focus', onRefreshIfEmpty);
      window.removeEventListener(CONNECTION_CHANGED_EVENT, onRefreshIfEmpty);
    };
  }, [cliHarnesses.length]);

  useEffect(() => {
    if (sessionsRefreshKey > 0 && selectedId && !streaming) {
      void loadDetail(selectedId).catch(() => {
        // tolerate deleted session race
      });
    }
  }, [sessionsRefreshKey, selectedId, streaming, loadDetail]);

  useEffect(() => {
    if (!selectedId) { lastWsSyncedSidRef.current = null; setDetail(null); return; }
    if (skipNextDetailLoadRef.current) { skipNextDetailLoadRef.current = false; lastWsSyncedSidRef.current = selectedId; return; }
    const shouldSyncWs = lastWsSyncedSidRef.current !== selectedId;
    lastWsSyncedSidRef.current = selectedId;
    void loadDetail(selectedId, { syncWorkspace: shouldSyncWs }).catch(() => {
      setDetail(null); setSelectedId(null);
      setSessionErrorRef.current(selectedId, null);
      onSessionChangeRef.current?.(null);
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
  const effortCtrl = useReasoningEffort(modelSelection, resolveRouteForSelection(modelSelection).localModelMeta?.supportedEfforts);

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

  const resolveAttachedContext = (chips: AttachedContextChip[]): Promise<string> =>
    resolveAttachedContextPure(workspaceRoot, chips);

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
  const sendStreamRef = useRef<((p?: string, c?: AttachedContextChip[], o?: Record<string, unknown>) => void) | null>(null);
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
      sessionIdOverride?: string | null; permissionOverride?: 'default' | 'plan' | 'acceptEdits';
      credentialModeOverride?: 'native' | 'bridge'; trustBypass?: boolean;
    },
  ) => {
    const rawInput = promptOverride ?? draft; const rawUserText = rawInput.trim();
    const activeChips = extraChips ?? attachedChips;
    if (activeChips.length > 0) lastTurnChipsRef.current = activeChips;
    const activeQuote = options?.quoteOverride !== undefined ? options.quoteOverride : (promptOverride ? null : quotedText);
    const skipUserPersistence = Boolean(options?.skipUserPersistence);
    const activeSelection = options?.selectionOverride ?? modelSelection;
    const effectiveSelectedId = options?.sessionIdOverride !== undefined ? options.sessionIdOverride : (selectedIdRef.current ?? selectedId);
    if ((!rawUserText && activeChips.length === 0 && !activeQuote?.trim()) || (streaming && !options?.failoverAttempted)) return;
    if (!options?.trustBypass && !options?.failoverAttempted && !trustGate.checkOrPrompt({ promptOverride, extraChips, options })) return;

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

    if (/^\/clear(?:\s+context)?$/i.test(rawUserText)) { handleContextResetCommand(effectiveSelectedId, detail?.messages ?? []); return; }
    const canTrySetup = activeChips.length === 0 && (!activeQuote || rawUserText.startsWith('/') || rawUserText.startsWith('>'));
    if (canTrySetup && (await tryStartConversationalSetup(rawInput, activeQuote))) {
      return;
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
    let turnCompleted = false;
    let turnFailed = false;
    let turnErrorMsg: string | undefined;
    let didAutoFailover = false;
    const resolvedPriorMessages = options?.priorMessagesOverride ?? detail?.messages ?? [];

    try {
      const priorMessages = sliceMessagesAfterReset(effectiveSelectedId, options?.priorMessagesOverride ?? detail?.messages ?? []);
      const contextBlock = await resolveAttachedContext(activeChips);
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
      const baseSysPrompt = singleCompanionExec ? singleCompanionExec.systemPrompt : priorMessages.length === 0 ? buildScopedMemoryContextBlock(memories, effectiveCwd) ?? undefined : undefined;
      const cliSystemPrompt = mergeSystemPrompts(baseSysPrompt, skillMcpPrompt);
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
        return;
      }

      let effectiveSkipUserPersistence = skipUserPersistence;
      if (!skipUserPersistence && targetSessionId) {
        const savedUpfront = await persistUserTurnUpfront({ targetSessionId, harnessKind: overrides.cliHarnessKind ?? activeHarness, composedPrompt, setDetail, setOptimisticUserText: () => handle.clearOptimisticUserText(), onSessionsMutated });
        if (savedUpfront) effectiveSkipUserPersistence = true;
      }
      const guardActiveView = <T,>(fn: (ev: T) => void) => (ev: T) => { if (selectedIdRef.current === targetSessionId) fn(ev); };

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
          await executeCliTurnAndPersist({
            targetSessionId, cliKind: activeCliKind, composedPrompt,
            executionPromptOverride: singleCompanionExec ? cleanExecPrompt : undefined,
            systemPrompt: cliSystemPrompt,
            modelOverride: overrides.modelId ?? singleCompanionExec?.modelOverride,
            reasoningEffort: effortCtrl.effort,
            permissionOverride: options?.permissionOverride ?? singleCompanionExec?.permissionOverride,
            companionMeta,
            magpieBridge: magpieTarget?.mode === 'cli' ? { baseUrl: magpieTarget.baseUrl, supplier: magpieTarget.supplier, inputCostPerMtok: overrides.localModelMeta?.inputCostPerMtok, outputCostPerMtok: overrides.localModelMeta?.outputCostPerMtok } : undefined,
            priorMessages, skipUserPersistence: effectiveSkipUserPersistence, workspaceRoot: effectiveCwd, cliPermissionMode: options?.permissionOverride ?? cliPermissionMode,
            effCredentialMode: options?.credentialModeOverride ?? resolveEffectiveCliCredentialMode(activeCliKind), pref: cliPrefsMap[activeCliKind], signal: handle.abortController.signal,
            externalCliSessionRef, activeCliTurnIdRef: handle.activeCliTurnIdRef, cliThinkingRef: handle.cliThinkingRef,
            onThinking: handle.appendThinking,
            onToolCall: handle.upsertTool,
            onToolResult: handle.completeTool,
            onPermissionRequest: guardActiveView(eng.handlePermissionRequest),
            onPermissionResolved: guardActiveView(eng.handlePermissionResolved),
            onUsageUpdate: guardActiveView(eng.setLiveUsage),
            onTurnChangeSet: guardActiveView(eng.handleTurnChangeSet),
            onDelta: handle.appendDelta,
            flushPendingStream: handle.flush, fetchSessionDetail, applySessionDetail, resetStreamingState: handle.finish, onSessionsMutated,
          });
          turnCompleted = true;
          return;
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
          companionMeta, priorMessages, skipUserPersistence: effectiveSkipUserPersistence, signal: handle.abortController.signal, cliThinkingRef: handle.cliThinkingRef,
          onThinking: handle.appendThinking, onDelta: handle.appendDelta,
          flushPendingStream: handle.flush, fetchSessionDetail, applySessionDetail, resetStreamingState: handle.finish, onSessionsMutated,
        });
        if (handled) {
          turnCompleted = true;
          return;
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
          companionMeta, priorMessages, skipUserPersistence: effectiveSkipUserPersistence, signal: handle.abortController.signal, cliThinkingRef: handle.cliThinkingRef,
          onThinking: handle.appendThinking, onDelta: handle.appendDelta,
          flushPendingStream: handle.flush, fetchSessionDetail, applySessionDetail, resetStreamingState: handle.finish, onSessionsMutated,
        });
        if (handled) {
          turnCompleted = true;
          return;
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
        signal: handle.abortController.signal,
        onDelta: handle.appendDelta,
        skipUserPersistence: effectiveSkipUserPersistence,
        flushPendingStream: handle.flush,
        fetchSessionDetail,
        applySessionDetail,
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
        await handleSendStream(rawUserText, activeChips, { skipUserPersistence: true, priorMessagesOverride: resolvedPriorMessages, quoteOverride: activeQuote, selectionOverride: nextRoute.value, failoverAttempted: true, sessionIdOverride: activeTargetSessionId });
        return;
      }
      if ((e as Error).name !== 'AbortError') {
        if (!activeTargetSessionId && !promptOverride) { setDraft(rawInput); setAttachedChips(activeChips); setQuotedText(activeQuote); }
        turnFailed = true;
        turnErrorMsg = e instanceof Error ? e.message : 'Streaming failed';
        handle.setError(turnErrorMsg);
      }
      if (activeTargetSessionId) {
        void fetchSessionDetail(activeTargetSessionId).then(applySessionDetail).catch(() => {});
      }
    } finally {
      if (didAutoFailover) return;
      if (turnCompleted && !turnFailed && options?.failoverAttempted) setSessionError(activeTargetSessionId, null);
      handle.finish();
      if (activeTargetSessionId && shouldMarkSessionUnreadOnFinish(activeTargetSessionId, selectedIdRef.current)) {
        if (turnCompleted) markSessionUnread(activeTargetSessionId, 'completed');
        else if (turnFailed) markSessionUnread(activeTargetSessionId, 'error');
      }
      if (turnCompleted || turnFailed) {
        notifyTurnOutcome({ sessionId: activeTargetSessionId, title: sessionTitle, outcome: turnCompleted ? 'completed' : 'error', errorMessage: turnFailed ? turnErrorMsg : undefined });
      }
    }
  };
  sendStreamRef.current = handleSendStream as typeof sendStreamRef.current;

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
  const handleEditMessage = useCallback((text: string) => { setDraft(text); focusComposerAtEnd(text); }, [focusComposerAtEnd]);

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
    handleAttachLocalFiles, handleAttachPastedText, attachmentNotice, clearAttachmentNotice,
    handleSelectSlash,
    handleSelectAt,
    insertComposerChar,
  } = useWorkspacePaletteActions({
    draft, caretPos, setDraft, setCaretPos, setQuotedText, setAttachedChips, textareaRef,
    skills, bots, memories, mcpServers: skillMcp.mcpServers, liveMcpTools: skillMcp.liveMcpTools, liveMcpBaseUrl: skillMcp.liveMcpBaseUrl,
    paletteFiles, workspaceRoot, activeHarness, selectSession, setInspectorOpen, setInspectorTab, handleHandoff, onOpenHandoffModal: () => setHandoffModalOpen(true), onOpenTeamPanel: () => collabPanels.setCollabOpen(true), handleSendStream,
  });

  triggerActiveRef.current = trigger.kind !== 'none';
  const collabPanels = useWorkspaceCollabPanels();
  const { rewindTarget, setRewindTarget, handleForkFromMessage, handleConfirmRewind, handleCommitInlineEdit } =
    useSessionBranching({ selectedId, detail, streaming, locale, setDetail, selectSession, onRestoreDraft: handleEditMessage, onResendAfterRewind: (nextText, priorMessages) => handleSendStream(nextText, [], { priorMessagesOverride: priorMessages }), onSessionsMutated });

  const turnQueue = useTurnQueue({
    sessionId: selectedId,
    streaming,
    onAbortActiveStream: () => {
      stopSessionStream(selectedId, (tid) => void cancelLocalCliTurn(tid));
      arenaAbortRef.current?.abort();
    },
    onDispatchTurn: (entry) =>
      handleSendStream(entry.text, entry.chips, { quoteOverride: entry.quotedText }),
  });

  const handleQueueWhileStreaming = useCallback(() => {
    if (!draft.trim() && attachedChips.length === 0 && !quotedText?.trim()) return;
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
  const showWelcome = persistedMessages.length === 0 && !optimisticUserText && !streaming && !arenaState && !inlineSquad.run && inlineSetupCards.length === 0;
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
        setDraft(val);
        setCaretPos(caret);
      }}
      onCaretChange={setCaretPos}
      onSend={() => void handleSendStream()}
      fileInputRef={fileInputRef}
      onInsertComposerChar={insertComposerChar}
      modelSelection={modelSelection}
      onModelSelectionChange={handleModelSelectionChange}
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
      onStopStream={() => {
        stopSessionStream(selectedId, (tid) => void cancelLocalCliTurn(tid));
        arenaAbortRef.current?.abort();
      }}
      onQueueWhileStreaming={handleQueueWhileStreaming}
      queueBannerNode={
        <PendingQueuePanel
          queue={turnQueue.queue}
          queueHeld={turnQueue.queueHeld}
          isZh={isZh}
          onToggleHold={() => turnQueue.setQueueHeld((h) => !h)}
          onMove={turnQueue.moveQueuedTurn}
          onEdit={(id) => {
            const restored = turnQueue.editQueuedTurn(id);
            if (!restored) return;
            setDraft(restored.text);
            setAttachedChips(restored.chips);
            setQuotedText(restored.quotedText);
            focusComposerAtEnd(restored.text);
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
        collabOpen={collabPanels.collabOpen}
        onToggleCollab={collabPanels.toggleCollab}
        onOpenInputHandoff={() => collabPanels.setHandoffOpen(true)}
        onOpenContinueHandoff={selectedId && persistedMessages.length > 0 ? () => setHandoffModalOpen(true) : undefined}
        hasCompanion={Boolean(activeBannerBot)}
        hasMessages={persistedMessages.length > 0}
        glanceOpen={collabPanels.glanceOpen}
        onToggleGlance={collabPanels.toggleGlance}
      />
      <div className="flex min-h-0 flex-1 overflow-hidden">
      <section className="flex min-w-0 flex-1 flex-col">

        {showWelcome ? (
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
            onPickSuggestion={(prompt) => void handleSendStream(prompt)}
            onFocusConnectCommand={() => {
              setDraft('/connect ');
              focusComposerAtEnd('/connect ');
            }}
            onShuffleSuggestions={() => setSuggestionBatch((n) => n + 1)}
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
            inlineSquadNode={inlineSquad.run ? <InlineSquadCard run={inlineSquad.run} onCancel={inlineSquad.cancel} onDismiss={inlineSquad.dismiss} onOpenOrca={() => onOpenOrcaTeam?.({ newTitle: inlineSquad.run?.goal.slice(0, 48), sessionId: selectedId })} onFollowUp={(p) => { setDraft(p); focusComposerAtEnd(p); }} /> : null}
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
            onInspectChangeSetDiff={(cs) => { eng.setInspectedChangeSet(cs ?? null); setInspectorOpen(true); setInspectorTab('diff'); }}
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
            onInspectAttachment={(kind, label) => {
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
            onQuickSendPrompt={(prompt) => void handleSendStream(prompt)}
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
      </section>

      <RewindConfirmModal open={Boolean(rewindTarget)} removedCount={rewindTarget ? persistedMessages.filter((m) => m.seq >= rewindTarget.seq).length : 0} targetMessage={rewindTarget} removedMessages={rewindTarget ? persistedMessages.filter((m) => m.seq >= rewindTarget.seq) : []} isZh={isZh} onClose={() => setRewindTarget(null)} onConfirm={() => void handleConfirmRewind()} />

      <WorkspaceCollabOverlays
        isZh={isZh}
        sessionId={selectedId}
        sessionTitle={sessionTitle}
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
        onOpenOrcaTeam={onOpenOrcaTeam}
      />

      {inspectorOpen && (
        <WorkspaceInspectorDrawer
          t={t}
          isZh={isZh} inspectorTab={inspectorTab} onTabChange={setInspectorTab}
          execPlane={execPlane} workspaceRoot={workspaceRoot} onWorkspaceRootChange={setWorkspaceRoot}
          fileFilter={fileFilter} onFileFilterChange={setFileFilter} onRefreshFiles={() => void refreshFilesAndSelected()}
          filesError={filesError} filteredFiles={filteredFiles} selectedFile={selectedFile}
          onOpenFile={(rel) => void handleOpenFile(rel)} diffStaged={diffStaged} onSetDiffStaged={setDiffStaged}
          onRefreshDiff={() => void loadGitDiff(diffStaged)}
          gitContext={gitContext} inspectedChangeSet={eng.inspectedChangeSet} onClearInspectedChangeSet={() => eng.setInspectedChangeSet(null)}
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
      )}
      <WorkspaceTrustModal {...trustGate.modalProps} />
      <SessionHandoffModal
        open={handoffModalOpen} sessionId={selectedId} sessionTitle={sessionTitle} currentHarness={activeHarness} workingDir={workspaceRoot} messages={persistedMessages} cliHarnesses={cliHarnesses} cliPrefsMap={cliPrefsMap}
        onClose={() => setHandoffModalOpen(false)}
        onSwitchInPlace={(next) => { void handleHandoff(next); setHandoffModalOpen(false); }}
        onCreateContinuedSession={(created, seedPrompt) => { onSessionsMutated?.(); selectSession(created.session.id); setDraft(seedPrompt); writeDraftStorage(created.session.id, seedPrompt); }}
      />
      </div>
    </div>
  );
}
