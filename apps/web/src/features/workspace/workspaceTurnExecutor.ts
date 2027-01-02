import { translate } from '../../i18n/translate';
import { apiRequest, getStoredToken, resolveApiUrl } from '../../lib/api';

function activeUiLocale(): string {
  try {
    return localStorage.getItem('mateone.locale') || 'en';
  } catch {
    return 'en';
  }
}
import { getConnectionConfig } from '../../lib/connection';
import type { PendingPermissionItem, TurnChangeSetItem } from '../../lib/engineeringApi';
import {
  streamLocalCliTurn,
  streamLocalModelChat,
} from '../../lib/localRuntime';
import { shouldUseLocalWorkspaceStore } from '../../lib/localWorkspaceStore';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import {
  computeTurnCostMicros,
  isLoopbackBaseUrl,
  isMagpieModel,
  parseMagpieModelDisplay,
  resolveMagpieExecutionTarget,
  shouldFallbackMagpieCliToBridge,
} from '../models/magpieSource';
import type {
  LocalCliHarnessInfo,
  LocalCliStatusEvent,
  LocalCliToolOutputDeltaEvent,
} from '../../lib/localRuntime';
import type { AccountWalletView, DiscoveredLocalModel } from '../models/types';
import { stripCompanionXmlTags } from './companionExecution';
import {
  buildMultimodalChatContent,
  parseAttachedImagesFromPrompt,
  stripImageDataUrlsForCli,
} from './composerImages';
import { extractLatestExternalSessionId } from './inFlightTurnJournal';
import { getSessionCompaction } from './contextCompaction';
import { resolveContextLimit } from './sessionTelemetry';
import { createTurnNarrationTracker } from './turnProcessNotes';
import {
  fetchActiveLocalAutomationTools,
  runOpenAiChatWithLocalMcpTools,
  ToolsUnsupportedError,
} from './mcpToolLoop';
import type { WorkspacePermissionMode } from './permissionModes';
import {
  buildPromptWithHistoryPure,
  runCustomProviderViaLocalBridgePure,
  streamBootEndpoint,
} from './workspaceRouting';
import {
  mergeThinkingIntoContent,
  stripThinkingTags,
  TOOL_INPUT_PREVIEW_MAX_CHARS,
  TOOL_OUTPUT_PREVIEW_MAX_CHARS,
  type ArenaSlotState,
  type ArenaState,
  type CustomProviderOption,
  type PersistedToolCallItem,
  type ResolvedRoute,
  type SessionDetailView,
  type SessionMessage,
  type SessionView,
} from './workspaceTypes';

export interface CliToolCallEvent {
  toolCallId: string;
  toolName: string;
  inputPreview: string;
}

export interface CliToolResultEvent {
  toolCallId: string;
  toolName: string;
  outputPreview: string;
  isError: boolean;
}

export interface ArenaSlotRunnerParams<TTool> {
  side: 'left' | 'right';
  sel: string;
  composedPrompt: string;
  routeOverride?: ResolvedRoute;
  systemPrompt?: string;
  executionPromptOverride?: string;
  modelOverride?: string;
  permissionOverride?: WorkspacePermissionMode;
  signal: AbortSignal;
  priorMessages: SessionMessage[];
  resolveRoute: (sel: string) => ResolvedRoute;
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  resolveEffectiveCliCredentialMode: (cliKind: string) => 'native' | 'bridge';
  cliPermissionMode: WorkspacePermissionMode;
  workspaceRoot: string;
  activeHarness: string;
  providers: CustomProviderOption[];
  locale?: string;
  isZh?: boolean;
  upsertTool: (list: TTool[], ev: CliToolCallEvent) => TTool[];
  completeTool: (list: TTool[], ev: CliToolResultEvent) => TTool[];
  setArenaState: React.Dispatch<React.SetStateAction<ArenaState<TTool> | null>>;
}

export async function runArenaSlotPure<TTool>(
  params: ArenaSlotRunnerParams<TTool>,
): Promise<ArenaSlotState<TTool>> {
  const {
    side,
    sel,
    composedPrompt,
    routeOverride,
    systemPrompt,
    executionPromptOverride,
    modelOverride,
    permissionOverride,
    signal,
    priorMessages,
    resolveRoute,
    cliPrefsMap,
    resolveEffectiveCliCredentialMode,
    cliPermissionMode,
    workspaceRoot,
    activeHarness,
    providers,
    locale,
    isZh,
    upsertTool,
    completeTool,
    setArenaState,
  } = params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');

  const startedAt = performance.now();
  const overrides = routeOverride ?? resolveRoute(sel);
  const cleanExecPrompt =
    executionPromptOverride ?? (stripCompanionXmlTags(composedPrompt) || composedPrompt);
  let snapshotSlot: ArenaSlotState<TTool> = {
    label: sel,
    selection: sel,
    buffer: '',
    thinking: '',
    tools: [],
    streaming: true,
    latencyMs: null,
    error: null,
    engine: sel,
    inputTokens: 0,
    outputTokens: 0,
    routeOverride,
    systemPrompt,
    executionPromptOverride,
    modelOverride,
    permissionOverride,
  };
  const updateSlot = (
    updater: (prev: ArenaSlotState<TTool>) => ArenaSlotState<TTool>,
  ) => {
    snapshotSlot = updater(snapshotSlot);
    setArenaState((cur) => {
      if (!cur) return cur;
      return side === 'left'
        ? { ...cur, left: updater(cur.left) }
        : { ...cur, right: updater(cur.right) };
    });
  };

  try {
    const cliHarnessesStub: LocalCliHarnessInfo[] = Object.entries(cliPrefsMap).map(([kind, pref]) => ({
      kind,
      displayName: kind,
      binary: kind,
      region: 'global',
      vendor: kind,
      brandKey: kind,
      available: pref?.enabled !== false && Boolean(pref?.customBinaryPath || true),
      loggedIn: true,
      protocol: 'cli',
      defaultModels: [],
      capabilities: {
        streaming: true,
        tools: true,
        resume: true,
        worktrees: false,
        planMode: true,
        effort: true,
        customBaseUrl: true,
        cancel: true,
        permissionModes: [],
      },
    }));
    const magpieTarget =
      overrides.route === 'local' || (overrides.route === 'custom' && isMagpieModel(overrides.localModelMeta))
        ? resolveMagpieExecutionTarget(overrides.localModelMeta, cliHarnessesStub, cliPrefsMap)
        : null;
    const activeCliKind =
      overrides.route === 'cli'
        ? overrides.cliHarnessKind
        : magpieTarget?.mode === 'cli'
          ? magpieTarget.cliKind
          : undefined;
    if (activeCliKind) {
      try {
        const cliKind = activeCliKind;
        const pref = cliPrefsMap[cliKind];
        const effCredentialMode =
          magpieTarget?.mode === 'cli' ? 'custom' : resolveEffectiveCliCredentialMode(cliKind);
        const cliSummaryPrompt = stripImageDataUrlsForCli(
          buildPromptWithHistoryPure(priorMessages, cleanExecPrompt),
        );
        const cliImages = parseAttachedImagesFromPrompt(cleanExecPrompt).images.map((img) => ({
          name: img.name,
          mimeType: img.mime,
          path: img.path ?? undefined,
          dataUrl: img.dataUrl ?? undefined,
        }));
        const summary = await streamLocalCliTurn(
          {
            harnessKind: cliKind,
            cwd: workspaceRoot.trim() || '.',
            prompt: cliSummaryPrompt,
            systemPrompt: systemPrompt?.trim() || undefined,
            interactivePermissions: false,
            model: overrides.modelId || modelOverride || pref?.defaultModel || undefined,
            binaryPath: pref?.customBinaryPath?.trim() || undefined,
            permissionMode: permissionOverride ?? cliPermissionMode,
            credentialMode: effCredentialMode,
            baseUrl:
              magpieTarget?.mode === 'cli'
                ? magpieTarget.baseUrl
                : effCredentialMode === 'bridge'
                  ? getConnectionConfig().localBridgeUrl
                  : undefined,
            apiKey: magpieTarget?.mode === 'cli' ? 'mateone-magpie-local' : undefined,
            images: cliImages.length > 0 ? cliImages : undefined,
            signal,
          },
          {
            onThinking: (delta) => updateSlot((s) => ({ ...s, thinking: s.thinking + delta })),
            onToolCall: (ev) =>
              updateSlot((s) => ({
                ...s,
                tools: upsertTool(s.tools, ev),
              })),
            onToolResult: (ev) =>
              updateSlot((s) => ({
                ...s,
                tools: completeTool(s.tools, ev),
              })),
            onDelta: (delta) => updateSlot((s) => ({ ...s, buffer: s.buffer + delta })),
          },
        );
        updateSlot((s) => ({
          ...s,
          buffer: s.buffer || summary.finalText,
          streaming: false,
          latencyMs: Math.round(performance.now() - startedAt),
          engine: magpieTarget?.mode === 'cli' ? `local-cli/${cliKind}+magpie` : `local-cli/${cliKind}`,
          model: summary.resolvedModel || overrides.modelId || modelOverride || pref?.defaultModel || undefined,
          supplier:
            routeOverride?.localModelMeta
              ? parseMagpieModelDisplay(routeOverride.localModelMeta).supplierLabel ?? undefined
              : magpieTarget?.supplier,
          inputTokens: summary.inputTokens,
          outputTokens: summary.outputTokens,
          costUsdMicros: overrides.localModelMeta
            ? computeTurnCostMicros(
                summary.inputTokens,
                summary.outputTokens,
                overrides.localModelMeta.inputCostPerMtok,
                overrides.localModelMeta.outputCostPerMtok,
              )
            : undefined,
        }));
        return snapshotSlot;
      } catch (cliErr) {
        const canFallback =
          magpieTarget?.mode === 'cli' &&
          Boolean(overrides.localBaseUrl || magpieTarget.baseUrl) &&
          Boolean(overrides.modelId) &&
          shouldFallbackMagpieCliToBridge(cliErr);
        if (!canFallback) throw cliErr;
        updateSlot((s) => ({ ...s, buffer: '', thinking: '', tools: [] }));
      }
    }

    const bridgeBaseUrl =
      magpieTarget?.mode === 'bridge' ? magpieTarget.baseUrl : overrides.localBaseUrl;
    if ((overrides.route === 'local' || magpieTarget) && bridgeBaseUrl && overrides.modelId) {
      const history = priorMessages
        .filter((m) => m.contentText?.trim())
        .slice(-12)
        .map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: stripImageDataUrlsForCli(stripCompanionXmlTags(stripThinkingTags(m.contentText ?? ''))),
        }));
      const messages = [
        ...(systemPrompt?.trim() ? [{ role: 'system', content: systemPrompt.trim() }] : []),
        ...history,
        { role: 'user', content: buildMultimodalChatContent(cleanExecPrompt) },
      ];
      const localRes = await streamLocalModelChat({
        baseUrl: bridgeBaseUrl,
        model: overrides.modelId,
        apiKey: isMagpieModel(overrides.localModelMeta) ? 'mateone-magpie-local' : undefined,
        messages,
        signal,
        onThinking: (delta) => updateSlot((s) => ({ ...s, thinking: s.thinking + delta })),
        onDelta: (delta) => updateSlot((s) => ({ ...s, buffer: s.buffer + delta })),
      });
      const parsedMagpie = overrides.localModelMeta
        ? parseMagpieModelDisplay(overrides.localModelMeta)
        : null;
      updateSlot((s) => ({
        ...s,
        buffer: s.buffer || localRes.content,
        streaming: false,
        latencyMs: Math.round(performance.now() - startedAt),
        engine: isMagpieModel(overrides.localModelMeta) ? 'magpie-router' : localRes.engine,
        supplier: parsedMagpie?.supplierLabel ?? undefined,
        inputTokens: localRes.inputTokens,
        outputTokens: localRes.outputTokens,
        costUsdMicros: overrides.localModelMeta
          ? computeTurnCostMicros(
              localRes.inputTokens,
              localRes.outputTokens,
              overrides.localModelMeta.inputCostPerMtok,
              overrides.localModelMeta.outputCostPerMtok,
            )
          : undefined,
      }));
      return snapshotSlot;
    }

    const customEndpointUrl =
      overrides.localBaseUrl ?? providers.find((p) => p.id === overrides.providerId)?.baseUrl;
    if (
      overrides.route === 'custom' &&
      overrides.providerId &&
      (shouldUseLocalWorkspaceStore() || isLoopbackBaseUrl(customEndpointUrl))
    ) {
      const customRes = await runCustomProviderViaLocalBridgePure({
        providerId: overrides.providerId,
        providers,
        explicitModelId: overrides.modelId,
        priorMessages,
        composedPrompt: cleanExecPrompt,
        systemPrompt,
        signal,
        callbacks: {
          onThinking: (delta) => updateSlot((s) => ({ ...s, thinking: s.thinking + delta })),
          onDelta: (delta) => updateSlot((s) => ({ ...s, buffer: s.buffer + delta })),
        },
      });
      updateSlot((s) => ({
        ...s,
        buffer: s.buffer || customRes.content,
        streaming: false,
        latencyMs: Math.round(performance.now() - startedAt),
        engine: `rust-bridge/${customRes.modelId}`,
        inputTokens: customRes.inputTokens,
        outputTokens: customRes.outputTokens,
      }));
      return snapshotSlot;
    }

    if (shouldUseLocalWorkspaceStore()) {
      throw new Error(translate(effLocale, 'ws.common.offlineLocalMode'));
    }

    const scratch = await apiRequest<SessionView>('/api/v1/sessions', {
      method: 'POST',
      body: JSON.stringify({
        title: `Arena ${side}: ${overrides.modelId || overrides.route}`,
        harnessKind: activeHarness,
        workingDir: workspaceRoot.trim() || '.',
        providerId:
          overrides.providerId && overrides.providerId !== 'local-auto' && overrides.providerId !== 'none'
            ? overrides.providerId
            : undefined,
        modelId: overrides.modelId,
        source: 'arena',
        imInboxBound: false,
      }),
    });
    try {
      let collected = '';
      const bootPrompt = buildPromptWithHistoryPure(priorMessages, cleanExecPrompt);
      await streamBootEndpoint(
        scratch.session.id,
        bootPrompt,
        overrides,
        signal,
        (delta) => {
          collected += delta;
          updateSlot((s) => ({ ...s, buffer: s.buffer + delta }));
        },
        false,
        systemPrompt,
      );
      updateSlot((s) => ({
        ...s,
        buffer: s.buffer || collected,
        streaming: false,
        latencyMs: Math.round(performance.now() - startedAt),
        engine: overrides.providerId || overrides.route,
        inputTokens: Math.max(1, Math.round(composedPrompt.length / 4)),
        outputTokens: Math.max(1, Math.round((s.buffer || collected).length / 4)),
      }));
    } finally {
      void apiRequest(`/api/v1/sessions/${scratch.session.id}`, { method: 'DELETE' }).catch(() => {});
    }
  } catch (err) {
    updateSlot((s) => ({
      ...s,
      streaming: false,
      latencyMs: Math.round(performance.now() - startedAt),
      error: err instanceof Error ? err.message : 'Execution failed',
    }));
  }
  return snapshotSlot;
}

export async function adoptArenaWinnerPure<TTool>(params: {
  arenaState: ArenaState<TTool>;
  side: 'left' | 'right';
  activeHarness: string;
  setArenaState: React.Dispatch<React.SetStateAction<ArenaState<TTool> | null>>;
  loadDetail: (id: string) => Promise<void>;
  setWallet: (w: AccountWalletView) => void;
  onSessionsMutated?: () => void;
}): Promise<void> {
  const {
    arenaState,
    side,
    activeHarness,
    setArenaState,
    loadDetail,
    setWallet,
    onSessionsMutated,
  } = params;
  const winner = side === 'left' ? arenaState.left : arenaState.right;
  const serializedTools: PersistedToolCallItem[] = Array.isArray(winner.tools)
    ? winner.tools
        .map((tool) => {
          const item = tool as Record<string, unknown>;
          const toolName = String(item.toolName ?? item.name ?? '').trim();
          const toolCallId = String(item.toolCallId ?? item.id ?? '').trim();
          if (!toolName || !toolCallId) return null;
          const out: PersistedToolCallItem = {
            toolCallId,
            toolName,
            inputPreview: String(item.inputPreview ?? item.preview ?? ''),
            outputPreview:
              typeof item.outputPreview === 'string'
                ? item.outputPreview
                : typeof item.liveOutput === 'string'
                  ? item.liveOutput
                  : undefined,
            status: item.status === 'error' ? 'error' : 'done',
          };
          return out;
        })
        .filter((x): x is PersistedToolCallItem => x !== null)
    : [];
  if (!winner.buffer.trim() && serializedTools.length === 0) return;
  if (!arenaState.userMessagePersisted) {
    await apiRequest(`/api/v1/sessions/${arenaState.sessionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        role: 'user',
        harnessKind: activeHarness,
        senderName: 'User',
        contentText: arenaState.composedPrompt,
      }),
    });
  }
  await apiRequest(`/api/v1/sessions/${arenaState.sessionId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      role: 'assistant',
      harnessKind: winner.routeOverride?.cliHarnessKind ?? activeHarness,
      senderName: winner.companionName ?? winner.label,
      contentText: mergeThinkingIntoContent(winner.thinking, winner.buffer),
      toolCallsJson: serializedTools.length > 0 ? JSON.stringify(serializedTools) : undefined,
      usageJson: JSON.stringify({
        inputTokens: winner.inputTokens,
        outputTokens: winner.outputTokens,
        engine: `${winner.engine} (Arena)`,
        model: winner.model,
        companionName: winner.companionName,
        companionHarness: winner.companionHarness,
        live: true,
      }),
    }),
  });
  const sid = arenaState.sessionId;
  setArenaState(null);
  await loadDetail(sid);
  window.dispatchEvent(new Event('mateone:wallet-updated'));
  void apiRequest<AccountWalletView>('/api/v1/billing/wallet')
    .then(setWallet)
    .catch(() => {});
  onSessionsMutated?.();
}

export interface DualArenaSlotSpec {
  label: string;
  selection: string;
  routeOverride?: ResolvedRoute;
  systemPrompt?: string;
  executionPromptOverride?: string;
  modelOverride?: string;
  reasoningEffort?: string | null;
  permissionOverride?: WorkspacePermissionMode;
  companionName?: string;
  companionHarness?: string;
}

export async function executeDualArenaDispatchPure<TTool>(params: {
  targetSessionId: string;
  activeHarness: string;
  displayPrompt: string;
  composedPrompt: string;
  mode?: 'pk' | 'debate';
  priorMessages: SessionMessage[];
  signal: AbortSignal;
  leftSpec: DualArenaSlotSpec;
  rightSpec: DualArenaSlotSpec;
  resolveRoute: (sel: string) => ResolvedRoute;
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  resolveEffectiveCliCredentialMode: (cliKind: string) => 'native' | 'bridge';
  cliPermissionMode: WorkspacePermissionMode;
  workspaceRoot: string;
  providers: CustomProviderOption[];
  locale?: string;
  isZh?: boolean;
  upsertTool: (list: TTool[], ev: CliToolCallEvent) => TTool[];
  completeTool: (list: TTool[], ev: CliToolResultEvent) => TTool[];
  fetchSessionDetail: (id: string) => Promise<SessionDetailView>;
  applySessionDetail: (d: SessionDetailView) => void;
  setOptimisticUserText: (val: string | null) => void;
  setArenaState: React.Dispatch<React.SetStateAction<ArenaState<TTool> | null>>;
  setWallet: (w: AccountWalletView) => void;
}): Promise<ArenaState<TTool>> {
  const {
    targetSessionId,
    activeHarness,
    displayPrompt,
    composedPrompt,
    mode = 'pk',
    priorMessages,
    signal,
    leftSpec,
    rightSpec,
    resolveRoute,
    cliPrefsMap,
    resolveEffectiveCliCredentialMode,
    cliPermissionMode,
    workspaceRoot,
    providers,
    locale,
    isZh,
    upsertTool,
    completeTool,
    fetchSessionDetail,
    applySessionDetail,
    setOptimisticUserText,
    setArenaState,
    setWallet,
  } = params;

  const toSlot = (spec: DualArenaSlotSpec): ArenaSlotState<TTool> => ({
    label: spec.label,
    selection: spec.selection,
    buffer: '',
    thinking: '',
    tools: [],
    streaming: true,
    latencyMs: null,
    error: null,
    engine: spec.selection,
    inputTokens: 0,
    outputTokens: 0,
    routeOverride: spec.routeOverride,
    systemPrompt: spec.systemPrompt,
    executionPromptOverride: spec.executionPromptOverride,
    modelOverride: spec.modelOverride,
    permissionOverride: spec.permissionOverride,
    companionName: spec.companionName,
    companionHarness: spec.companionHarness,
  });

  let userPersisted = false;
  const savedUser = await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      role: 'user',
      harnessKind: leftSpec.routeOverride?.cliHarnessKind ?? activeHarness,
      senderName: 'User',
      contentText: composedPrompt,
    }),
  }).catch(() => null);
  if (savedUser) {
    userPersisted = true;
    const seededDetail = await fetchSessionDetail(targetSessionId).catch(() => null);
    if (seededDetail) applySessionDetail(seededDetail);
  }
  const initialLeft = toSlot(leftSpec);
  const initialRight = toSlot(rightSpec);
  setOptimisticUserText(null);
  setArenaState({
    sessionId: targetSessionId,
    displayPrompt,
    composedPrompt,
    userMessagePersisted: userPersisted,
    mode,
    left: initialLeft,
    right: initialRight,
    debate: null,
  });
  const [finalLeft, finalRight] = await Promise.all([
    runArenaSlotPure<TTool>({
      side: 'left',
      sel: leftSpec.selection,
      composedPrompt,
      routeOverride: leftSpec.routeOverride,
      systemPrompt: leftSpec.systemPrompt,
      executionPromptOverride: leftSpec.executionPromptOverride,
      modelOverride: leftSpec.modelOverride,
      permissionOverride: leftSpec.permissionOverride,
      signal,
      priorMessages,
      resolveRoute,
      cliPrefsMap,
      resolveEffectiveCliCredentialMode,
      cliPermissionMode,
      workspaceRoot,
      activeHarness,
      providers,
      isZh,
      upsertTool,
      completeTool,
      setArenaState,
    }),
    runArenaSlotPure<TTool>({
      side: 'right',
      sel: rightSpec.selection,
      composedPrompt,
      routeOverride: rightSpec.routeOverride,
      systemPrompt: rightSpec.systemPrompt,
      executionPromptOverride: rightSpec.executionPromptOverride,
      modelOverride: rightSpec.modelOverride,
      permissionOverride: rightSpec.permissionOverride,
      signal,
      priorMessages,
      resolveRoute,
      cliPrefsMap,
      resolveEffectiveCliCredentialMode,
      cliPermissionMode,
      workspaceRoot,
      activeHarness,
      providers,
      isZh,
      upsertTool,
      completeTool,
      setArenaState,
    }),
  ]);
  window.dispatchEvent(new Event('mateone:wallet-updated'));
  void apiRequest<AccountWalletView>('/api/v1/billing/wallet')
    .then(setWallet)
    .catch(() => {});
  return {
    sessionId: targetSessionId,
    displayPrompt,
    composedPrompt,
    userMessagePersisted: userPersisted,
    mode,
    left: { ...initialLeft, ...finalLeft, label: initialLeft.label, routeOverride: initialLeft.routeOverride, systemPrompt: initialLeft.systemPrompt, executionPromptOverride: initialLeft.executionPromptOverride, modelOverride: initialLeft.modelOverride, permissionOverride: initialLeft.permissionOverride, companionName: initialLeft.companionName, companionHarness: initialLeft.companionHarness },
    right: { ...initialRight, ...finalRight, label: initialRight.label, routeOverride: initialRight.routeOverride, systemPrompt: initialRight.systemPrompt, executionPromptOverride: initialRight.executionPromptOverride, modelOverride: initialRight.modelOverride, permissionOverride: initialRight.permissionOverride, companionName: initialRight.companionName, companionHarness: initialRight.companionHarness },
    debate: null,
  };
}

export async function retryArenaSlotsPure<TTool>(params: {
  snapshot: ArenaState<TTool>;
  sides: Array<'left' | 'right'>;
  priorMessages: SessionMessage[];
  signal: AbortSignal;
  resolveRoute: (sel: string) => ResolvedRoute;
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  resolveEffectiveCliCredentialMode: (cliKind: string) => 'native' | 'bridge';
  cliPermissionMode: WorkspacePermissionMode;
  workspaceRoot: string;
  activeHarness: string;
  providers: CustomProviderOption[];
  locale?: string;
  isZh?: boolean;
  upsertTool: (list: TTool[], ev: CliToolCallEvent) => TTool[];
  completeTool: (list: TTool[], ev: CliToolResultEvent) => TTool[];
  setArenaState: React.Dispatch<React.SetStateAction<ArenaState<TTool> | null>>;
}): Promise<void> {
  const { snapshot, sides, priorMessages, signal, setArenaState, ...rest } = params;
  setArenaState((cur) => {
    if (!cur) return cur;
    const resetSlot = (slot: ArenaSlotState<TTool>): ArenaSlotState<TTool> => ({
      ...slot,
      buffer: '',
      thinking: '',
      tools: [],
      streaming: true,
      latencyMs: null,
      error: null,
    });
    return {
      ...cur,
      left: sides.includes('left') ? resetSlot(cur.left) : cur.left,
      right: sides.includes('right') ? resetSlot(cur.right) : cur.right,
    };
  });
  await Promise.all(
    sides.map((s) => {
      const slot = s === 'left' ? snapshot.left : snapshot.right;
      return runArenaSlotPure<TTool>({
        side: s,
        sel: slot.selection,
        composedPrompt: snapshot.composedPrompt,
        routeOverride: slot.routeOverride,
        systemPrompt: slot.systemPrompt,
        executionPromptOverride: slot.executionPromptOverride,
        modelOverride: slot.modelOverride,
        permissionOverride: slot.permissionOverride,
        signal,
        priorMessages,
        setArenaState,
        ...rest,
      });
    }),
  );
}

export function resolveTurnChangeSetForPersistence(
  changeSet: TurnChangeSetItem | null,
  capturedToolCount: number,
): TurnChangeSetItem | null {
  if (!changeSet || !changeSet.files?.length) return null;
  return capturedToolCount > 0 ? changeSet : null;
}

export async function executeCliTurnAndPersist(params: {
  targetSessionId: string;
  cliKind: string;
  composedPrompt: string;
  executionPromptOverride?: string;
  systemPrompt?: string;
  modelOverride?: string;
  reasoningEffort?: string | null;
  permissionOverride?: WorkspacePermissionMode;
  companionMeta?: { name: string; harness: string };
  magpieBridge?: {
    baseUrl: string;
    supplier?: string;
    inputCostPerMtok?: number | null;
    outputCostPerMtok?: number | null;
  };
  priorMessages: SessionMessage[];
  skipUserPersistence: boolean;
  workspaceRoot: string;
  cliPermissionMode: WorkspacePermissionMode;
  effCredentialMode: 'native' | 'bridge';
  pref?: LocalCliPeerPref;
  signal: AbortSignal;
  externalCliSessionRef: React.MutableRefObject<Record<string, string>>;
  activeCliTurnIdRef: React.MutableRefObject<string | null>;
  cliThinkingRef: React.MutableRefObject<string>;
  onThinking: (delta: string) => void;
  onStatus?: (ev: LocalCliStatusEvent) => void;
  onToolCall: (ev: CliToolCallEvent) => void;
  onToolOutputDelta?: (ev: LocalCliToolOutputDeltaEvent) => void;
  onToolResult: (ev: CliToolResultEvent) => void;
  onPermissionRequest?: (ev: PendingPermissionItem) => void;
  onPermissionResolved?: (ev: { requestId: string; decision: string; optionId?: string | null }) => void;
  onUsageUpdate?: (ev: { inputTokens: number; outputTokens: number }) => void;
  onTurnChangeSet?: (ev: TurnChangeSetItem) => void;
  onDelta: (delta: string) => void;
  onExternalSessionBound?: (externalSessionId: string) => void;
  isAppUnloading?: () => boolean;
  flushPendingStream: () => void;
  fetchSessionDetail: (id: string) => Promise<SessionDetailView>;
  applySessionDetail: (d: SessionDetailView) => void;
  resetStreamingState: () => void;
  onSessionsMutated?: () => void;
}): Promise<{
  interrupted?: boolean;
  externalSessionId?: string | null;
  partialSummary?: string;
}> {
  const {
    targetSessionId,
    cliKind,
    composedPrompt,
    executionPromptOverride,
    systemPrompt,
    modelOverride,
    reasoningEffort,
    permissionOverride,
    companionMeta,
    magpieBridge,
    priorMessages,
    skipUserPersistence,
    workspaceRoot,
    cliPermissionMode,
    effCredentialMode,
    pref,
    signal,
    externalCliSessionRef,
    activeCliTurnIdRef,
    cliThinkingRef,
    onThinking,
    onStatus,
    onToolCall,
    onToolOutputDelta,
    onToolResult,
    onPermissionRequest,
    onPermissionResolved,
    onUsageUpdate,
    onTurnChangeSet,
    onDelta,
    onExternalSessionBound,
    isAppUnloading,
    flushPendingStream,
    fetchSessionDetail,
    applySessionDetail,
    resetStreamingState,
    onSessionsMutated,
  } = params;

  const routeScope = magpieBridge ? `magpie:${magpieBridge.baseUrl}` : effCredentialMode;
  const resumeKey = `${targetSessionId}::${cliKind}::${routeScope}`;
  let existingResumeId = externalCliSessionRef.current[resumeKey] ?? null;
  if (!existingResumeId) {
    const persistedExtId = extractLatestExternalSessionId(priorMessages);
    if (persistedExtId) {
      existingResumeId = persistedExtId;
      externalCliSessionRef.current[resumeKey] = persistedExtId;
    }
  }
  const execBody = executionPromptOverride ?? composedPrompt;
  const cliPrompt = stripImageDataUrlsForCli(
    existingResumeId
      ? execBody
      : buildPromptWithHistoryPure(priorMessages, execBody, {
          compaction: getSessionCompaction(targetSessionId),
          contextWindowTokens: resolveContextLimit(modelOverride || pref?.defaultModel || cliKind),
        }),
  );
  const cliImages = parseAttachedImagesFromPrompt(execBody).images.map((img) => ({
    name: img.name,
    mimeType: img.mime,
    path: img.path ?? undefined,
    dataUrl: img.dataUrl ?? undefined,
  }));

  const userPersistPromise = skipUserPersistence
    ? Promise.resolve(null)
    : apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          role: 'user',
          harnessKind: cliKind,
          senderName: 'User',
          contentText: composedPrompt,
        }),
      }).catch(() => null);

  const changeSetRef: { current: TurnChangeSetItem | null } = { current: null };
  const capturedTools: PersistedToolCallItem[] = [];
  const narrationTracker = createTurnNarrationTracker();
  let streamedText = '';
  let needsParagraphBreak = false;
  let cliSummary;
  try {
    cliSummary = await streamLocalCliTurn(
      {
        harnessKind: cliKind,
        cwd: workspaceRoot.trim() || '.',
        prompt: cliPrompt,
        sessionId: targetSessionId,
        interactivePermissions: true,
        model:
          effCredentialMode === 'bridge' && !magpieBridge
            ? modelOverride || undefined
            : modelOverride || pref?.defaultModel || undefined,
        binaryPath: pref?.customBinaryPath?.trim() || undefined,
        permissionMode: permissionOverride ?? cliPermissionMode,
        resumeSessionId: existingResumeId,
        credentialMode: magpieBridge ? 'custom' : effCredentialMode,
        baseUrl: magpieBridge
          ? magpieBridge.baseUrl
          : effCredentialMode === 'bridge'
            ? getConnectionConfig().localBridgeUrl
            : undefined,
        apiKey: magpieBridge ? 'mateone-magpie-local' : undefined,
        reasoningEffort,
        systemPrompt: systemPrompt?.trim() || undefined,
        images: cliImages.length > 0 ? cliImages : undefined,
        signal,
      },
      {
        onStart: (meta) => {
          activeCliTurnIdRef.current = meta.turnId;
        },
        onStatus: (ev) => {
          if (ev.stage === 'session_bound' && ev.detail?.trim()) {
            const boundId = ev.detail.trim();
            externalCliSessionRef.current[resumeKey] = boundId;
            onExternalSessionBound?.(boundId);
          }
          onStatus?.(ev);
        },
        onThinking,
        onToolCall: (ev) => {
          const entry: PersistedToolCallItem = {
            toolCallId: ev.toolCallId,
            toolName: ev.toolName,
            inputPreview: ev.inputPreview.slice(0, TOOL_INPUT_PREVIEW_MAX_CHARS),
            status: 'done',
          };
          const idx = capturedTools.findIndex((t) => t.toolCallId === ev.toolCallId);
          if (idx >= 0) {
            capturedTools[idx] = { ...capturedTools[idx], ...entry };
          } else {
            capturedTools.push(entry);
          }
          if (streamedText.length > 0) {
            needsParagraphBreak = true;
          }
          narrationTracker.markToolCall();
          onToolCall(ev);
        },
        onToolOutputDelta,
        onToolResult: (ev) => {
          const idx = capturedTools.findIndex((t) => t.toolCallId === ev.toolCallId);
          if (idx >= 0) {
            capturedTools[idx] = {
              ...capturedTools[idx],
              outputPreview: ev.outputPreview.slice(0, TOOL_OUTPUT_PREVIEW_MAX_CHARS),
              status: ev.isError ? 'error' : 'done',
            };
          } else {
            capturedTools.push({
              toolCallId: ev.toolCallId,
              toolName: ev.toolName,
              inputPreview: '',
              outputPreview: ev.outputPreview.slice(0, TOOL_OUTPUT_PREVIEW_MAX_CHARS),
              status: ev.isError ? 'error' : 'done',
            });
          }
          if (streamedText.length > 0) {
            needsParagraphBreak = true;
          }
          onToolResult(ev);
        },
        onPermissionRequest,
        onPermissionResolved,
        onUsageUpdate,
        onTurnChangeSet: (cs) => {
          if (capturedTools.length > 0) {
            changeSetRef.current = cs;
            onTurnChangeSet?.(cs);
          }
        },
        onDelta: (delta) => {
          narrationTracker.pushDelta(delta);
          if (needsParagraphBreak && delta.length > 0) {
            needsParagraphBreak = false;
            if (!streamedText.endsWith('\n\n') && !delta.startsWith('\n')) {
              const sep = streamedText.endsWith('\n') ? '\n' : '\n\n';
              const chunk = sep + delta;
              streamedText += chunk;
              onDelta(chunk);
              return;
            }
          }
          streamedText += delta;
          onDelta(delta);
        },
      },
    );
  } catch (err) {
    if ((err as Error)?.name === 'AbortError' || signal.aborted) {
      flushPendingStream();
      activeCliTurnIdRef.current = null;
      await userPersistPromise;
      const effectivePartialChangeSet = resolveTurnChangeSetForPersistence(
        changeSetRef.current,
        capturedTools.length,
      );
      const hasPartial =
        Boolean(streamedText.trim()) ||
        Boolean(cliThinkingRef.current.trim()) ||
        capturedTools.length > 0 ||
        Boolean(effectivePartialChangeSet?.files?.length);
      if (hasPartial) {
        const partialDelivery = narrationTracker.resolveFinalDelivery(streamedText);
        const unloading = Boolean(isAppUnloading?.());
        const savedExtId = externalCliSessionRef.current[resumeKey] ?? null;
        await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            role: 'assistant',
            harnessKind: cliKind,
            senderName: companionMeta?.name ?? cliKind,
            contentText: mergeThinkingIntoContent(cliThinkingRef.current, partialDelivery.finalContent),
            toolCallsJson: capturedTools.length > 0 ? JSON.stringify(capturedTools) : undefined,
            usageJson: JSON.stringify({
              engine: magpieBridge
                ? `local-cli/${cliKind}+magpie`
                : `local-cli/${cliKind}${effCredentialMode === 'bridge' ? '+bridge' : ''}`,
              model:
                modelOverride ||
                (effCredentialMode === 'bridge' && !magpieBridge
                  ? 'Bridge'
                  : pref?.defaultModel || undefined),
              supplier: magpieBridge?.supplier,
              companionName: companionMeta?.name,
              companionHarness: companionMeta?.harness,
              ...(partialDelivery.processNotes.length > 0
                ? { processNotes: partialDelivery.processNotes }
                : {}),
              ...(savedExtId ? { externalSessionId: savedExtId } : {}),
              live: true,
              ...(unloading
                ? {
                    interrupted: true,
                    turnEnd: { outcome: 'interrupted', trigger: 'app_restart', endedAt: Date.now() },
                  }
                : {
                    stopped: true,
                    turnEnd: { outcome: 'stopped', trigger: 'stop_button', endedAt: Date.now() },
                  }),
              changeSet: effectivePartialChangeSet,
            }),
          }),
        }).catch(() => null);
        const freshDetail = await fetchSessionDetail(targetSessionId);
        applySessionDetail(freshDetail);
        resetStreamingState();
        onSessionsMutated?.();
        return {
          interrupted: unloading,
          externalSessionId: savedExtId,
          partialSummary: partialDelivery.finalContent.slice(0, 480) || undefined,
        };
      }
    }
    throw err;
  }

  flushPendingStream();
  activeCliTurnIdRef.current = null;
  if (cliSummary.externalSessionId) {
    externalCliSessionRef.current[resumeKey] = cliSummary.externalSessionId;
  }
  await userPersistPromise;
  const effectiveChangeSet = resolveTurnChangeSetForPersistence(
    changeSetRef.current,
    capturedTools.length,
  );
  const hasChangeSet = Boolean(effectiveChangeSet?.files?.length);
  const resolvedExtId =
    cliSummary.externalSessionId ?? externalCliSessionRef.current[resumeKey] ?? null;

  if (cliSummary.interrupted) {
    const partialText = cliSummary.finalText || streamedText;
    const hasPartial =
      Boolean(partialText.trim()) ||
      Boolean(cliThinkingRef.current.trim()) ||
      capturedTools.length > 0 ||
      hasChangeSet;
    if (hasPartial) {
      const partialDelivery = narrationTracker.resolveFinalDelivery(partialText);
      await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          role: 'assistant',
          harnessKind: cliKind,
          senderName: companionMeta?.name ?? cliKind,
          contentText: mergeThinkingIntoContent(
            cliThinkingRef.current,
            partialDelivery.finalContent,
          ),
          toolCallsJson: capturedTools.length > 0 ? JSON.stringify(capturedTools) : undefined,
          usageJson: JSON.stringify({
            turnId: cliSummary.turnId,
            inputTokens: cliSummary.inputTokens,
            outputTokens: cliSummary.outputTokens,
            engine: magpieBridge
              ? `local-cli/${cliKind}+magpie`
              : `local-cli/${cliKind}${effCredentialMode === 'bridge' ? '+bridge' : ''}`,
            model:
              cliSummary.resolvedModel ||
              modelOverride ||
              (effCredentialMode === 'bridge' && !magpieBridge
                ? 'Bridge'
                : pref?.defaultModel || undefined),
            ...(reasoningEffort && reasoningEffort !== 'auto' ? { reasoningEffort } : {}),
            supplier: magpieBridge?.supplier,
            companionName: companionMeta?.name,
            companionHarness: companionMeta?.harness,
            ...(partialDelivery.processNotes.length > 0
              ? { processNotes: partialDelivery.processNotes }
              : {}),
            ...(resolvedExtId ? { externalSessionId: resolvedExtId } : {}),
            live: true,
            interrupted: true,
            turnEnd: { outcome: 'interrupted', trigger: 'stream_eof', endedAt: Date.now() },
            changeSet: effectiveChangeSet,
          }),
        }),
      }).catch(() => null);
      const freshDetail = await fetchSessionDetail(targetSessionId);
      applySessionDetail(freshDetail);
      resetStreamingState();
      onSessionsMutated?.();
    }
    return {
      interrupted: true,
      externalSessionId: resolvedExtId,
      partialSummary: partialText.slice(0, 480) || undefined,
    };
  }

  if (!cliSummary.finalText?.trim() && capturedTools.length === 0 && !hasChangeSet) {
    throw new Error(
      `${cliKind} completed without returning any text output. Check CLI login or model configuration.`,
    );
  }
  const computedCostMicros = magpieBridge
    ? computeTurnCostMicros(
        cliSummary.inputTokens,
        cliSummary.outputTokens,
        magpieBridge.inputCostPerMtok,
        magpieBridge.outputCostPerMtok,
      )
    : undefined;
  const finalDelivery = narrationTracker.resolveFinalDelivery(cliSummary.finalText || '');
  await apiRequest(`/api/v1/sessions/${targetSessionId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      role: 'assistant',
      harnessKind: cliKind,
      senderName: companionMeta?.name ?? cliKind,
      contentText: mergeThinkingIntoContent(cliThinkingRef.current, finalDelivery.finalContent),
      toolCallsJson: capturedTools.length > 0 ? JSON.stringify(capturedTools) : undefined,
      usageJson: JSON.stringify({
        turnId: cliSummary.turnId,
        inputTokens: cliSummary.inputTokens,
        outputTokens: cliSummary.outputTokens,
        engine: magpieBridge
          ? `local-cli/${cliKind}+magpie`
          : `local-cli/${cliKind}${effCredentialMode === 'bridge' ? '+bridge' : ''}`,
        model:
          cliSummary.resolvedModel ||
          modelOverride ||
          (effCredentialMode === 'bridge' && !magpieBridge
            ? 'Bridge'
            : pref?.defaultModel || undefined),
        ...(reasoningEffort && reasoningEffort !== 'auto' ? { reasoningEffort } : {}),
        supplier: magpieBridge?.supplier,
        costUsdMicros: computedCostMicros,
        companionName: companionMeta?.name,
        companionHarness: companionMeta?.harness,
        ...(finalDelivery.processNotes.length > 0
          ? { processNotes: finalDelivery.processNotes }
          : {}),
        live: true,
        externalSessionId: cliSummary.externalSessionId,
        changeSet: effectiveChangeSet,
      }),
    }),
  });

  const freshDetail = await fetchSessionDetail(targetSessionId);
  applySessionDetail(freshDetail);
  resetStreamingState();
  onSessionsMutated?.();
  return { interrupted: false, externalSessionId: resolvedExtId };
}

export async function executeCloudTurnAndPersist(params: {
  targetSessionId: string;
  composedPrompt: string;
  systemPrompt?: string;
  overrides: ResolvedRoute;
  activeHarness?: string;
  priorMessages?: SessionMessage[];
  permissionMode?: WorkspacePermissionMode;
  workspaceRoot?: string;
  userIntent?: string;
  onRequestToolApproval?: (
    item: PendingPermissionItem,
  ) => Promise<'allow_once' | 'allow_session' | 'reject'>;
  signal: AbortSignal;
  cliThinkingRef?: React.MutableRefObject<string>;
  onThinking?: (delta: string) => void;
  onToolCall?: (ev: CliToolCallEvent) => void;
  onToolResult?: (ev: CliToolResultEvent) => void;
  onDelta: (delta: string) => void;
  skipUserPersistence: boolean;
  flushPendingStream: () => void;
  fetchSessionDetail: (id: string) => Promise<SessionDetailView>;
  applySessionDetail: (d: SessionDetailView) => void;
  resetStreamingState: () => void;
  setWallet: (w: AccountWalletView) => void;
  onSessionsMutated?: () => void;
}): Promise<void> {
  const {
    targetSessionId,
    composedPrompt,
    systemPrompt,
    overrides,
    activeHarness = 'mateone-cloud',
    priorMessages = [],
    permissionMode,
    workspaceRoot,
    userIntent,
    onRequestToolApproval,
    signal,
    cliThinkingRef,
    onThinking,
    onToolCall,
    onToolResult,
    onDelta,
    skipUserPersistence,
    flushPendingStream,
    fetchSessionDetail,
    applySessionDetail,
    resetStreamingState,
    setWallet,
    onSessionsMutated,
  } = params;

  const token = getStoredToken();
  if (overrides.route === 'cloud' && overrides.modelId && token) {
    const toolBundle = await fetchActiveLocalAutomationTools(signal);
    if (toolBundle && toolBundle.tools.length > 0) {
      let streamedCloudText = '';
      const capturedCloudTools: PersistedToolCallItem[] = [];
      try {
        const history = priorMessages
          .filter((m) => m.contentText?.trim())
          .slice(-16)
          .map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: stripImageDataUrlsForCli(
              stripCompanionXmlTags(stripThinkingTags(m.contentText ?? '')),
            ),
          }));
        const cleanUserContent = systemPrompt?.trim()
          ? stripCompanionXmlTags(composedPrompt) || composedPrompt
          : composedPrompt;
        const messages = [
          ...(systemPrompt?.trim() ? [{ role: 'system', content: systemPrompt.trim() }] : []),
          ...history,
          { role: 'user', content: buildMultimodalChatContent(cleanUserContent) },
        ];
        const loopRes = await runOpenAiChatWithLocalMcpTools({
          endpointUrl: resolveApiUrl('/v1/chat/completions'),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          model: overrides.modelId,
          messages,
          tools: toolBundle.tools,
          systemToolAddendum: toolBundle.systemAddendum,
          permissionMode,
          workspaceRoot,
          userIntent,
          sessionId: targetSessionId,
          onRequestToolApproval,
          engine: 'openai-chat',
          signal,
          onThinking,
          onToolCall: (ev) => {
            capturedCloudTools.push({
              toolCallId: ev.toolCallId,
              toolName: ev.toolName,
              inputPreview: ev.inputPreview,
              status: 'done',
            });
            onToolCall?.(ev);
          },
          onToolResult: (ev) => {
            const idx = capturedCloudTools.findIndex((t) => t.toolCallId === ev.toolCallId);
            if (idx >= 0) {
              capturedCloudTools[idx] = {
                ...capturedCloudTools[idx],
                outputPreview: ev.outputPreview,
                status: ev.isError ? 'error' : 'done',
              };
            }
            onToolResult?.(ev);
          },
          onDelta: (delta) => {
            streamedCloudText += delta;
            onDelta(delta);
          },
        });
        flushPendingStream();
        await persistUserAndAssistantTurn({
          targetSessionId,
          harnessKind: activeHarness,
          senderName: overrides.modelId,
          composedPrompt,
          skipUserPersistence,
          assistantContent: mergeThinkingIntoContent(
            cliThinkingRef?.current ?? '',
            loopRes.content,
          ),
          toolCallsJson:
            loopRes.toolCalls.length > 0 ? JSON.stringify(loopRes.toolCalls) : undefined,
          usageJson: JSON.stringify({
            inputTokens: loopRes.inputTokens,
            outputTokens: loopRes.outputTokens,
            engine: 'openai-chat',
            model: overrides.modelId,
            live: true,
          }),
          fetchSessionDetail,
          applySessionDetail,
          resetStreamingState,
          onSessionsMutated,
        });
        window.dispatchEvent(new Event('mateone:wallet-updated'));
        void apiRequest<AccountWalletView>('/api/v1/billing/wallet')
          .then(setWallet)
          .catch(() => {});
        return;
      } catch (err) {
        if (err instanceof ToolsUnsupportedError) {
          // Fall through cleanly to legacy /turns/stream endpoint
        } else {
          const isAborted = (err as Error)?.name === 'AbortError' || signal.aborted;
          if (isAborted) {
            flushPendingStream();
            const partialAssistant = mergeThinkingIntoContent(
              cliThinkingRef?.current ?? '',
              streamedCloudText,
            );
            if (partialAssistant.trim() || capturedCloudTools.length > 0) {
              await persistUserAndAssistantTurn({
                targetSessionId,
                harnessKind: activeHarness,
                senderName: overrides.modelId,
                composedPrompt,
                skipUserPersistence,
                assistantContent: partialAssistant,
                toolCallsJson:
                  capturedCloudTools.length > 0
                    ? JSON.stringify(capturedCloudTools)
                    : undefined,
                usageJson: JSON.stringify({
                  engine: 'openai-chat',
                  model: overrides.modelId,
                  live: true,
                  stopped: true,
                }),
                fetchSessionDetail,
                applySessionDetail,
                resetStreamingState,
                onSessionsMutated,
              }).catch(() => null);
              return;
            }
          }
          throw err;
        }
      }
    }
  }

  await streamBootEndpoint(
    targetSessionId,
    composedPrompt,
    overrides,
    signal,
    onDelta,
    skipUserPersistence,
    systemPrompt,
  );
  flushPendingStream();

  const freshDetail = await fetchSessionDetail(targetSessionId);
  applySessionDetail(freshDetail);
  resetStreamingState();
  window.dispatchEvent(new Event('mateone:wallet-updated'));
  void apiRequest<AccountWalletView>('/api/v1/billing/wallet')
    .then(setWallet)
    .catch(() => {});
  onSessionsMutated?.();
}

async function persistUserAndAssistantTurn(params: {
  targetSessionId: string;
  harnessKind: string;
  senderName: string;
  composedPrompt: string;
  skipUserPersistence: boolean;
  assistantContent: string;
  toolCallsJson?: string;
  usageJson: string;
  fetchSessionDetail: (id: string) => Promise<SessionDetailView>;
  applySessionDetail: (d: SessionDetailView) => void;
  resetStreamingState: () => void;
  onSessionsMutated?: () => void;
}): Promise<void> {
  if (!params.skipUserPersistence) {
    await apiRequest(`/api/v1/sessions/${params.targetSessionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        role: 'user',
        harnessKind: params.harnessKind,
        senderName: 'User',
        contentText: params.composedPrompt,
      }),
    });
  }
  await apiRequest(`/api/v1/sessions/${params.targetSessionId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      role: 'assistant',
      harnessKind: params.harnessKind,
      senderName: params.senderName,
      contentText: params.assistantContent,
      toolCallsJson: params.toolCallsJson,
      usageJson: params.usageJson,
    }),
  });
  const freshDetail = await params.fetchSessionDetail(params.targetSessionId);
  params.applySessionDetail(freshDetail);
  params.resetStreamingState();
  params.onSessionsMutated?.();
}

export async function persistUserTurnUpfront(params: {
  targetSessionId: string;
  harnessKind: string;
  composedPrompt: string;
  setDetail: React.Dispatch<React.SetStateAction<SessionDetailView | null>>;
  setOptimisticUserText: (v: string | null) => void;
  onSessionsMutated?: () => void;
}): Promise<SessionMessage | null> {
  try {
    const savedUser = await apiRequest<SessionMessage>(
      `/api/v1/sessions/${params.targetSessionId}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({
          role: 'user',
          harnessKind: params.harnessKind,
          senderName: 'User',
          contentText: params.composedPrompt,
        }),
      },
    );
    params.setDetail((cur) => {
      if (!cur || cur.session.session.id !== params.targetSessionId) return cur;
      if (cur.messages.some((m) => m.id === savedUser.id)) return cur;
      return { ...cur, messages: [...cur.messages, savedUser] };
    });
    params.setOptimisticUserText(null);
    params.onSessionsMutated?.();
    return savedUser;
  } catch {
    return null;
  }
}

function createToolCallCapture(
  onToolCall?: (ev: CliToolCallEvent) => void,
  onToolResult?: (ev: CliToolResultEvent) => void,
) {
  const map = new Map<string, PersistedToolCallItem>();
  return {
    handleToolCall: (ev: CliToolCallEvent) => {
      map.set(ev.toolCallId, {
        toolCallId: ev.toolCallId,
        toolName: ev.toolName,
        inputPreview: ev.inputPreview ?? '',
        status: 'done',
      });
      onToolCall?.(ev);
    },
    handleToolResult: (ev: CliToolResultEvent) => {
      const prev = map.get(ev.toolCallId);
      map.set(ev.toolCallId, {
        toolCallId: ev.toolCallId,
        toolName: prev?.toolName ?? ev.toolName,
        inputPreview: prev?.inputPreview ?? '',
        outputPreview: ev.outputPreview ?? prev?.outputPreview,
        status: ev.isError ? 'error' : 'done',
      });
      onToolResult?.(ev);
    },
    snapshot: (): PersistedToolCallItem[] => Array.from(map.values()),
  };
}

export async function executeLocalModelTurnAndPersist(params: {
  targetSessionId: string;
  activeHarness: string;
  localBaseUrl: string;
  modelId: string;
  reasoningEffort?: string | null;
  localModelMeta?: DiscoveredLocalModel;
  composedPrompt: string;
  executionPromptOverride?: string;
  systemPrompt?: string;
  companionMeta?: { name: string; harness: string };
  magpieBridge?: {
    baseUrl: string;
    supplier?: string;
    inputCostPerMtok?: number | null;
    outputCostPerMtok?: number | null;
  };
  priorMessages: SessionMessage[];
  skipUserPersistence: boolean;
  permissionMode?: WorkspacePermissionMode;
  workspaceRoot?: string;
  userIntent?: string;
  onRequestToolApproval?: (
    item: PendingPermissionItem,
  ) => Promise<'allow_once' | 'allow_session' | 'reject'>;
  signal: AbortSignal;
  cliThinkingRef: React.MutableRefObject<string>;
  onThinking: (delta: string) => void;
  onToolCall?: (ev: CliToolCallEvent) => void;
  onToolResult?: (ev: CliToolResultEvent) => void;
  onDelta: (delta: string) => void;
  onInterrupted?: () => void;
  isAppUnloading?: () => boolean;
  flushPendingStream: () => void;
  fetchSessionDetail: (id: string) => Promise<SessionDetailView>;
  applySessionDetail: (d: SessionDetailView) => void;
  resetStreamingState: () => void;
  onSessionsMutated?: () => void;
}): Promise<boolean> {
  let streamedLocalText = '';
  const toolCapture = createToolCallCapture(params.onToolCall, params.onToolResult);
  try {
    const history = params.priorMessages
      .filter((m) => m.contentText?.trim())
      .slice(-16)
      .map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: stripImageDataUrlsForCli(stripCompanionXmlTags(stripThinkingTags(m.contentText ?? ''))),
      }));
    const finalUserContent =
      params.executionPromptOverride ??
      (params.systemPrompt?.trim()
        ? stripCompanionXmlTags(params.composedPrompt) || params.composedPrompt
        : params.composedPrompt);
    const messages = [
      ...(params.systemPrompt?.trim() ? [{ role: 'system', content: params.systemPrompt.trim() }] : []),
      ...history,
      { role: 'user', content: buildMultimodalChatContent(finalUserContent) },
    ];
    let localRes: {
      content: string;
      inputTokens: number;
      outputTokens: number;
      engine: string;
      toolCalls?: PersistedToolCallItem[];
      interrupted?: boolean;
    } | null = null;
    const toolBundle = await fetchActiveLocalAutomationTools(params.signal);
    if (toolBundle && toolBundle.tools.length > 0) {
      const cleanBase = params.localBaseUrl.trim().replace(/\/+$/, '');
      const upstreamBase = cleanBase.endsWith('/v1') ? cleanBase.slice(0, -3) : cleanBase;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-mateone-upstream-url': upstreamBase,
        'x-mateone-target-protocol': 'openai-chat',
      };
      if (isMagpieModel(params.localModelMeta)) {
        headers.Authorization = 'Bearer mateone-magpie-local';
      }
      try {
        localRes = await runOpenAiChatWithLocalMcpTools({
          endpointUrl: `${getConnectionConfig().localBridgeUrl}/v1/chat/completions`,
          headers,
          model: params.modelId,
          messages,
          tools: toolBundle.tools,
          systemToolAddendum: toolBundle.systemAddendum,
          reasoningEffort: params.reasoningEffort,
          permissionMode: params.permissionMode,
          workspaceRoot: params.workspaceRoot,
          userIntent: params.userIntent,
          sessionId: params.targetSessionId,
          onRequestToolApproval: params.onRequestToolApproval,
          engine: 'rust-llm-bridge/local',
          signal: params.signal,
          onThinking: params.onThinking,
          onToolCall: toolCapture.handleToolCall,
          onToolResult: toolCapture.handleToolResult,
          onDelta: (delta) => {
            streamedLocalText += delta;
            params.onDelta(delta);
          },
        });
      } catch (err) {
        if (!(err instanceof ToolsUnsupportedError)) throw err;
      }
    }
    if (!localRes) {
      localRes = await streamLocalModelChat({
        baseUrl: params.localBaseUrl,
        model: params.modelId,
        apiKey: isMagpieModel(params.localModelMeta) ? 'mateone-magpie-local' : undefined,
        reasoningEffort: params.reasoningEffort,
        messages,
        signal: params.signal,
        onThinking: params.onThinking,
        onDelta: (delta) => {
          streamedLocalText += delta;
          params.onDelta(delta);
        },
      });
    }
    params.flushPendingStream();
    if (!localRes.content.trim() && !localRes.toolCalls?.length) {
      throw new Error(
        translate(activeUiLocale(), 'ws.turn.emptyLocalResp', { model: params.modelId }),
      );
    }
    const parsedMagpie = params.localModelMeta
      ? parseMagpieModelDisplay(params.localModelMeta)
      : null;
    const costUsdMicros = params.localModelMeta
      ? computeTurnCostMicros(
          localRes.inputTokens,
          localRes.outputTokens,
          params.localModelMeta.inputCostPerMtok,
          params.localModelMeta.outputCostPerMtok,
        )
      : undefined;
    await persistUserAndAssistantTurn({
      targetSessionId: params.targetSessionId,
      harnessKind: params.activeHarness,
      senderName: params.companionMeta?.name ?? parsedMagpie?.cleanName ?? params.modelId,
      composedPrompt: params.composedPrompt,
      skipUserPersistence: params.skipUserPersistence,
      assistantContent: mergeThinkingIntoContent(params.cliThinkingRef.current, localRes.content),
      toolCallsJson:
        localRes.toolCalls && localRes.toolCalls.length > 0
          ? JSON.stringify(localRes.toolCalls)
          : undefined,
      usageJson: JSON.stringify({
        inputTokens: localRes.inputTokens,
        outputTokens: localRes.outputTokens,
        engine:
          params.localModelMeta?.runtime === 'magpie' ? 'magpie-router' : localRes.engine,
        model: params.modelId,
        ...(params.reasoningEffort && params.reasoningEffort !== 'auto'
          ? { reasoningEffort: params.reasoningEffort }
          : {}),
        supplier: parsedMagpie?.supplierLabel ?? undefined,
        costUsdMicros,
        companionName: params.companionMeta?.name,
        companionHarness: params.companionMeta?.harness,
        live: true,
        ...(localRes.interrupted
          ? {
              interrupted: true,
              turnEnd: { outcome: 'interrupted', trigger: 'stream_eof', endedAt: Date.now() },
            }
          : {}),
      }),
      fetchSessionDetail: params.fetchSessionDetail,
      applySessionDetail: params.applySessionDetail,
      resetStreamingState: params.resetStreamingState,
      onSessionsMutated: params.onSessionsMutated,
    });
    if (localRes.interrupted) {
      params.onInterrupted?.();
    }
    return true;
  } catch (localErr) {
    const isAborted = (localErr as Error)?.name === 'AbortError' || params.signal.aborted;
    if (isAborted) {
      params.flushPendingStream();
      const partialAssistant = mergeThinkingIntoContent(
        params.cliThinkingRef.current,
        streamedLocalText,
      );
      const capturedTools = toolCapture.snapshot();
      if (partialAssistant.trim() || capturedTools.length > 0) {
        const parsedMagpie = params.localModelMeta
          ? parseMagpieModelDisplay(params.localModelMeta)
          : null;
        const unloading = Boolean(params.isAppUnloading?.());
        await persistUserAndAssistantTurn({
          targetSessionId: params.targetSessionId,
          harnessKind: params.activeHarness,
          senderName: params.companionMeta?.name ?? parsedMagpie?.cleanName ?? params.modelId,
          composedPrompt: params.composedPrompt,
          skipUserPersistence: params.skipUserPersistence,
          assistantContent: partialAssistant,
          toolCallsJson: capturedTools.length > 0 ? JSON.stringify(capturedTools) : undefined,
          usageJson: JSON.stringify({
            engine:
              params.localModelMeta?.runtime === 'magpie' ? 'magpie-router' : 'local-model',
            model: params.modelId,
            supplier: parsedMagpie?.supplierLabel ?? undefined,
            companionName: params.companionMeta?.name,
            companionHarness: params.companionMeta?.harness,
            live: true,
            ...(unloading
              ? {
                  interrupted: true,
                  turnEnd: { outcome: 'interrupted', trigger: 'app_restart', endedAt: Date.now() },
                }
              : {
                  stopped: true,
                  turnEnd: { outcome: 'stopped', trigger: 'stop_button', endedAt: Date.now() },
                }),
          }),
          fetchSessionDetail: params.fetchSessionDetail,
          applySessionDetail: params.applySessionDetail,
          resetStreamingState: params.resetStreamingState,
          onSessionsMutated: params.onSessionsMutated,
        }).catch(() => null);
        if (unloading) {
          params.onInterrupted?.();
        }
        return true;
      }
    }
    const errMsg = localErr instanceof Error ? localErr.message : '';
    const isBridgeUnreachable =
      !isAborted &&
      (errMsg.includes('Failed to fetch') || errMsg.includes('NetworkError'));
    if (!isBridgeUnreachable) {
      if (!params.skipUserPersistence) {
        await apiRequest(`/api/v1/sessions/${params.targetSessionId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            role: 'user',
            harnessKind: params.activeHarness,
            senderName: 'User',
            contentText: params.composedPrompt,
          }),
        }).catch(() => null);
      }
      throw localErr;
    }
    return false;
  }
}

export async function executeCustomBridgeTurnAndPersist(params: {
  targetSessionId: string;
  activeHarness: string;
  providerId: string;
  providers: CustomProviderOption[];
  explicitModelId?: string;
  composedPrompt: string;
  executionPromptOverride?: string;
  systemPrompt?: string;
  companionMeta?: { name: string; harness: string };
  magpieBridge?: {
    baseUrl: string;
    supplier?: string;
    inputCostPerMtok?: number | null;
    outputCostPerMtok?: number | null;
  };
  priorMessages: SessionMessage[];
  skipUserPersistence: boolean;
  permissionMode?: WorkspacePermissionMode;
  workspaceRoot?: string;
  userIntent?: string;
  onRequestToolApproval?: (
    item: PendingPermissionItem,
  ) => Promise<'allow_once' | 'allow_session' | 'reject'>;
  signal: AbortSignal;
  cliThinkingRef: React.MutableRefObject<string>;
  onThinking: (delta: string) => void;
  onToolCall?: (ev: CliToolCallEvent) => void;
  onToolResult?: (ev: CliToolResultEvent) => void;
  onDelta: (delta: string) => void;
  onInterrupted?: () => void;
  isAppUnloading?: () => boolean;
  flushPendingStream: () => void;
  fetchSessionDetail: (id: string) => Promise<SessionDetailView>;
  applySessionDetail: (d: SessionDetailView) => void;
  resetStreamingState: () => void;
  onSessionsMutated?: () => void;
}): Promise<boolean> {
  let streamedCustomText = '';
  const toolCapture = createToolCallCapture(params.onToolCall, params.onToolResult);
  try {
    const customRes = await runCustomProviderViaLocalBridgePure({
      providerId: params.providerId,
      providers: params.providers,
      explicitModelId: params.explicitModelId,
      priorMessages: params.priorMessages,
      composedPrompt: params.executionPromptOverride ?? params.composedPrompt,
      systemPrompt: params.systemPrompt,
      permissionMode: params.permissionMode,
      workspaceRoot: params.workspaceRoot,
      userIntent: params.userIntent,
      sessionId: params.targetSessionId,
      onRequestToolApproval: params.onRequestToolApproval,
      signal: params.signal,
      callbacks: {
        onThinking: params.onThinking,
        onToolCall: toolCapture.handleToolCall,
        onToolResult: toolCapture.handleToolResult,
        onDelta: (delta) => {
          streamedCustomText += delta;
          params.onDelta(delta);
        },
      },
    });
    params.flushPendingStream();
    if (!customRes.content.trim() && !customRes.toolCalls?.length) {
      throw new Error(
        translate(activeUiLocale(), 'ws.turn.emptyCustomResp', { model: customRes.modelId }),
      );
    }
    await persistUserAndAssistantTurn({
      targetSessionId: params.targetSessionId,
      harnessKind: params.activeHarness,
      senderName: params.companionMeta?.name ?? customRes.modelId,
      composedPrompt: params.composedPrompt,
      skipUserPersistence: params.skipUserPersistence,
      assistantContent: mergeThinkingIntoContent(params.cliThinkingRef.current, customRes.content),
      toolCallsJson:
        customRes.toolCalls && customRes.toolCalls.length > 0
          ? JSON.stringify(customRes.toolCalls)
          : undefined,
      usageJson: JSON.stringify({
        inputTokens: customRes.inputTokens,
        outputTokens: customRes.outputTokens,
        engine: customRes.engine,
        model: customRes.modelId,
        companionName: params.companionMeta?.name,
        companionHarness: params.companionMeta?.harness,
        live: true,
      }),
      fetchSessionDetail: params.fetchSessionDetail,
      applySessionDetail: params.applySessionDetail,
      resetStreamingState: params.resetStreamingState,
      onSessionsMutated: params.onSessionsMutated,
    });
    return true;
  } catch (err) {
    const isAborted = (err as Error)?.name === 'AbortError' || params.signal.aborted;
    if (isAborted) {
      params.flushPendingStream();
      const partialAssistant = mergeThinkingIntoContent(
        params.cliThinkingRef.current,
        streamedCustomText,
      );
      const capturedTools = toolCapture.snapshot();
      if (partialAssistant.trim() || capturedTools.length > 0) {
        const providerLabel =
          params.providers.find((p) => p.id === params.providerId)?.name ?? params.providerId;
        await persistUserAndAssistantTurn({
          targetSessionId: params.targetSessionId,
          harnessKind: params.activeHarness,
          senderName: params.companionMeta?.name ?? params.explicitModelId ?? providerLabel,
          composedPrompt: params.composedPrompt,
          skipUserPersistence: params.skipUserPersistence,
          assistantContent: partialAssistant,
          toolCallsJson: capturedTools.length > 0 ? JSON.stringify(capturedTools) : undefined,
          usageJson: JSON.stringify({
            engine: `custom/${params.providerId}`,
            model: params.explicitModelId,
            companionName: params.companionMeta?.name,
            companionHarness: params.companionMeta?.harness,
            live: true,
            stopped: true,
          }),
          fetchSessionDetail: params.fetchSessionDetail,
          applySessionDetail: params.applySessionDetail,
          resetStreamingState: params.resetStreamingState,
          onSessionsMutated: params.onSessionsMutated,
        }).catch(() => null);
        return true;
      }
    }
    throw err;
  }
}
