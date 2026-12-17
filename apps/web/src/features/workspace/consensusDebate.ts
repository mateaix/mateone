import { translate } from '../../i18n';
import { apiRequest } from '../../lib/api';
import { getConnectionConfig } from '../../lib/connection';
import { streamLocalCliTurn, streamLocalModelChat } from '../../lib/localRuntime';
import { shouldUseLocalWorkspaceStore } from '../../lib/localWorkspaceStore';
import type { LocalCliPeerPref } from '../models/modelPrefs';
import { isLoopbackBaseUrl, isMagpieModel } from '../models/magpieSource';
import type { AccountWalletView } from '../models/types';
import { buildCliCompanionPrompt, stripCompanionXmlTags } from './companionExecution';
import {
  buildPromptWithHistoryPure,
  runCustomProviderViaLocalBridgePure,
  streamBootEndpoint,
} from './workspaceRouting';
import {
  mergeThinkingIntoContent,
  type ArenaSlotState,
  type ArenaState,
  type CustomProviderOption,
  type ResolvedRoute,
  type SessionMessage,
  type SessionView,
} from './workspaceTypes';

export type DebatePhase = 'proposals' | 'critique' | 'synthesis' | 'complete' | 'error';

export interface DebateSlotResult {
  label: string;
  selection: string;
  buffer: string;
  thinking: string;
  streaming: boolean;
  latencyMs: number | null;
  error: string | null;
  engine: string;
  inputTokens: number;
  outputTokens: number;
}

export interface ConsensusDebateState {
  phase: DebatePhase;
  judgeSelection: string;
  judgeLabel: string;
  critiqueA: DebateSlotResult;
  critiqueB: DebateSlotResult;
  verdict: DebateSlotResult | null;
}

export interface DebateEnvParams {
  resolveRoute: (sel: string) => ResolvedRoute;
  cliPrefsMap: Record<string, LocalCliPeerPref>;
  resolveEffectiveCliCredentialMode: (cliKind: string) => 'native' | 'bridge';
  cliPermissionMode: 'default' | 'plan' | 'acceptEdits';
  workspaceRoot: string;
  activeHarness: string;
  providers: CustomProviderOption[];
  locale?: string;
  isZh?: boolean;
}

export function buildCrossCritiquePrompt(params: {
  originalPrompt: string;
  selfLabel: string;
  selfAnswer: string;
  peerLabel: string;
  peerAnswer: string;
  locale?: string;
  isZh?: boolean;
}): { systemPrompt: string; userPrompt: string } {
  const { originalPrompt, selfLabel, selfAnswer, peerLabel, peerAnswer, locale, isZh } = params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');
  return {
    systemPrompt: translate(effLocale, 'ws.debate.critiqueSys'),
    userPrompt: translate(effLocale, 'ws.debate.critiqueUser', {
      originalPrompt,
      selfLabel,
      selfAnswer: selfAnswer.slice(0, 1800),
      peerLabel,
      peerAnswer: peerAnswer.slice(0, 1800),
    }),
  };
}

export function buildConsensusVerdictPrompt(params: {
  originalPrompt: string;
  labelA: string;
  answerA: string;
  critiqueBByA: string;
  labelB: string;
  answerB: string;
  critiqueAByB: string;
  locale?: string;
  isZh?: boolean;
}): { systemPrompt: string; userPrompt: string } {
  const {
    originalPrompt,
    labelA,
    answerA,
    critiqueBByA,
    labelB,
    answerB,
    critiqueAByB,
    locale,
    isZh,
  } = params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');
  const noneText = translate(effLocale, 'ws.debate.none');
  return {
    systemPrompt: translate(effLocale, 'ws.debate.verdictSys'),
    userPrompt: translate(effLocale, 'ws.debate.verdictUser', {
      originalPrompt,
      labelA,
      answerA: answerA.slice(0, 2000),
      critiqueBByA: critiqueBByA.slice(0, 900) || noneText,
      labelB,
      answerB: answerB.slice(0, 2000),
      critiqueAByB: critiqueAByB.slice(0, 900) || noneText,
    }),
  };
}

export async function streamAnyRouteTurnPure(
  params: DebateEnvParams & {
    sel: string;
    routeOverride?: ResolvedRoute;
    systemPrompt: string;
    userPrompt: string;
    modelOverride?: string;
    permissionOverride?: 'default' | 'plan' | 'acceptEdits';
    signal: AbortSignal;
    onThinking?: (delta: string) => void;
    onDelta?: (delta: string) => void;
  },
): Promise<{
  text: string;
  thinking: string;
  engine: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}> {
  const {
    sel,
    routeOverride,
    systemPrompt,
    userPrompt,
    modelOverride,
    permissionOverride,
    signal,
    resolveRoute,
    cliPrefsMap,
    resolveEffectiveCliCredentialMode,
    cliPermissionMode,
    workspaceRoot,
    activeHarness,
    providers,
    locale,
    isZh,
    onThinking,
    onDelta,
  } = params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');

  const startedAt = performance.now();
  const overrides = routeOverride ?? resolveRoute(sel);
  const cleanPrompt = stripCompanionXmlTags(userPrompt) || userPrompt;

  if (overrides.route === 'cli' && overrides.cliHarnessKind) {
    const cliKind = overrides.cliHarnessKind;
    const pref = cliPrefsMap[cliKind];
    const effCredentialMode = resolveEffectiveCliCredentialMode(cliKind);
    const cliPromptBody = systemPrompt.trim()
      ? buildCliCompanionPrompt(systemPrompt, cleanPrompt)
      : cleanPrompt;
    let buf = '';
    let think = '';
    const summary = await streamLocalCliTurn(
      {
        harnessKind: cliKind,
        cwd: workspaceRoot.trim() || '.',
        prompt: cliPromptBody,
        interactivePermissions: false,
        model: modelOverride || pref?.defaultModel || undefined,
        binaryPath: pref?.customBinaryPath?.trim() || undefined,
        permissionMode: permissionOverride ?? cliPermissionMode,
        credentialMode: effCredentialMode,
        baseUrl: effCredentialMode === 'bridge' ? getConnectionConfig().localBridgeUrl : undefined,
        signal,
      },
      {
        onThinking: (delta) => {
          think += delta;
          onThinking?.(delta);
        },
        onDelta: (delta) => {
          buf += delta;
          onDelta?.(delta);
        },
      },
    );
    return {
      text: buf || summary.finalText,
      thinking: think,
      engine: `local-cli/${cliKind}`,
      inputTokens: summary.inputTokens,
      outputTokens: summary.outputTokens,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  }

  if (overrides.route === 'local' && overrides.localBaseUrl && overrides.modelId) {
    let buf = '';
    let think = '';
    const localRes = await streamLocalModelChat({
      baseUrl: overrides.localBaseUrl,
      model: overrides.modelId,
      apiKey: isMagpieModel(overrides.localModelMeta) ? 'mateone-magpie-local' : undefined,
      messages: [
        ...(systemPrompt.trim() ? [{ role: 'system', content: systemPrompt.trim() }] : []),
        { role: 'user', content: cleanPrompt },
      ],
      signal,
      onThinking: (delta) => {
        think += delta;
        onThinking?.(delta);
      },
      onDelta: (delta) => {
        buf += delta;
        onDelta?.(delta);
      },
    });
    return {
      text: buf || localRes.content,
      thinking: think,
      engine: isMagpieModel(overrides.localModelMeta) ? 'magpie-router' : localRes.engine,
      inputTokens: localRes.inputTokens,
      outputTokens: localRes.outputTokens,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  }

  const customEndpointUrl =
    overrides.localBaseUrl ?? providers.find((p) => p.id === overrides.providerId)?.baseUrl;
  if (
    overrides.route === 'custom' &&
    overrides.providerId &&
    (shouldUseLocalWorkspaceStore() || isLoopbackBaseUrl(customEndpointUrl))
  ) {
    let buf = '';
    let think = '';
    const customRes = await runCustomProviderViaLocalBridgePure({
      providerId: overrides.providerId,
      providers,
      explicitModelId: overrides.modelId,
      priorMessages: [],
      composedPrompt: cleanPrompt,
      systemPrompt,
      signal,
      callbacks: {
        onThinking: (delta) => {
          think += delta;
          onThinking?.(delta);
        },
        onDelta: (delta) => {
          buf += delta;
          onDelta?.(delta);
        },
      },
    });
    return {
      text: buf || customRes.content,
      thinking: think,
      engine: `rust-bridge/${customRes.modelId}`,
      inputTokens: customRes.inputTokens,
      outputTokens: customRes.outputTokens,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  }

  if (shouldUseLocalWorkspaceStore()) {
    throw new Error(translate(effLocale, 'ws.common.offlineLocalMode'));
  }

  const scratch = await apiRequest<SessionView>('/api/v1/sessions', {
    method: 'POST',
    body: JSON.stringify({
      title: `Debate: ${overrides.modelId || overrides.route}`,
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
    const bootPrompt = buildPromptWithHistoryPure([], cleanPrompt);
    await streamBootEndpoint(
      scratch.session.id,
      bootPrompt,
      overrides,
      signal,
      (delta) => {
        collected += delta;
        onDelta?.(delta);
      },
      false,
      systemPrompt,
    );
    return {
      text: collected,
      thinking: '',
      engine: overrides.providerId || overrides.route,
      inputTokens: Math.max(1, Math.round(cleanPrompt.length / 4)),
      outputTokens: Math.max(1, Math.round(collected.length / 4)),
      latencyMs: Math.round(performance.now() - startedAt),
    };
  } finally {
    void apiRequest(`/api/v1/sessions/${scratch.session.id}`, { method: 'DELETE' }).catch(() => {});
  }
}

function emptyDebateSlot(label: string, selection: string): DebateSlotResult {
  return {
    label,
    selection,
    buffer: '',
    thinking: '',
    streaming: true,
    latencyMs: null,
    error: null,
    engine: selection,
    inputTokens: 0,
    outputTokens: 0,
  };
}

export async function runConsensusDebatePure<TTool>(
  params: DebateEnvParams & {
    snapshot: ArenaState<TTool>;
    judgeSelection: string;
    judgeLabel: string;
    signal: AbortSignal;
    setArenaState: React.Dispatch<React.SetStateAction<ArenaState<TTool> | null>>;
  },
): Promise<void> {
  const { snapshot, judgeSelection, judgeLabel, signal, setArenaState, ...env } = params;
  const effectiveJudgeSel =
    judgeSelection === 'same-as-left' || !judgeSelection ? snapshot.left.selection : judgeSelection;
  const effectiveJudgeLabel =
    judgeSelection === 'same-as-left' || !judgeSelection ? snapshot.left.label : judgeLabel;
  const effectiveJudgeRoute =
    judgeSelection === 'same-as-left' || !judgeSelection ? snapshot.left.routeOverride : undefined;

  const critiqueALabel = `${snapshot.left.label} → ${snapshot.right.label}`;
  const critiqueBLabel = `${snapshot.right.label} → ${snapshot.left.label}`;

  setArenaState((cur) => {
    if (!cur) return cur;
    return {
      ...cur,
      mode: 'debate',
      debate: {
        phase: 'critique',
        judgeSelection: effectiveJudgeSel,
        judgeLabel: effectiveJudgeLabel,
        critiqueA: emptyDebateSlot(critiqueALabel, snapshot.left.selection),
        critiqueB: emptyDebateSlot(critiqueBLabel, snapshot.right.selection),
        verdict: null,
      },
    };
  });

  const patchCritique = (
    key: 'critiqueA' | 'critiqueB',
    updater: (prev: DebateSlotResult) => DebateSlotResult,
  ) => {
    setArenaState((cur) => {
      if (!cur?.debate) return cur;
      return {
        ...cur,
        debate: {
          ...cur.debate,
          [key]: updater(cur.debate[key]),
        },
      };
    });
  };

  const runCritique = async (
    key: 'critiqueA' | 'critiqueB',
    selfSlot: ArenaSlotState<TTool>,
    peerSlot: ArenaSlotState<TTool>,
  ): Promise<string> => {
    const { systemPrompt, userPrompt } = buildCrossCritiquePrompt({
      originalPrompt: snapshot.displayPrompt,
      selfLabel: selfSlot.label,
      selfAnswer: selfSlot.buffer,
      peerLabel: peerSlot.label,
      peerAnswer: peerSlot.buffer,
      locale: env.locale,
      isZh: env.isZh,
    });
    const startedAt = performance.now();
    try {
      const res = await streamAnyRouteTurnPure({
        ...env,
        sel: selfSlot.selection,
        routeOverride: selfSlot.routeOverride,
        systemPrompt: selfSlot.systemPrompt
          ? `${selfSlot.systemPrompt}\n\n${systemPrompt}`
          : systemPrompt,
        userPrompt,
        modelOverride: selfSlot.modelOverride,
        permissionOverride: selfSlot.permissionOverride,
        signal,
        onThinking: (d) => patchCritique(key, (s) => ({ ...s, thinking: s.thinking + d })),
        onDelta: (d) => patchCritique(key, (s) => ({ ...s, buffer: s.buffer + d })),
      });
      patchCritique(key, (s) => ({
        ...s,
        buffer: s.buffer || res.text,
        thinking: s.thinking || res.thinking,
        streaming: false,
        latencyMs: res.latencyMs,
        engine: res.engine,
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
      }));
      return res.text;
    } catch (err) {
      patchCritique(key, (s) => ({
        ...s,
        streaming: false,
        latencyMs: Math.round(performance.now() - startedAt),
        error: err instanceof Error ? err.message : 'Critique failed',
      }));
      return '';
    }
  };

  const [critiqueBByA, critiqueAByB] = await Promise.all([
    runCritique('critiqueA', snapshot.left, snapshot.right),
    runCritique('critiqueB', snapshot.right, snapshot.left),
  ]);

  if (signal.aborted) return;

  setArenaState((cur) => {
    if (!cur?.debate) return cur;
    return {
      ...cur,
      debate: {
        ...cur.debate,
        phase: 'synthesis',
        verdict: emptyDebateSlot(effectiveJudgeLabel, effectiveJudgeSel),
      },
    };
  });

  const patchVerdict = (updater: (prev: DebateSlotResult) => DebateSlotResult) => {
    setArenaState((cur) => {
      if (!cur?.debate?.verdict) return cur;
      return {
        ...cur,
        debate: {
          ...cur.debate,
          verdict: updater(cur.debate.verdict),
        },
      };
    });
  };

  const { systemPrompt: judgeSys, userPrompt: judgeUser } = buildConsensusVerdictPrompt({
    originalPrompt: snapshot.displayPrompt,
    labelA: snapshot.left.label,
    answerA: snapshot.left.buffer,
    critiqueBByA,
    labelB: snapshot.right.label,
    answerB: snapshot.right.buffer,
    critiqueAByB,
    locale: env.locale,
    isZh: env.isZh,
  });

  const judgeStarted = performance.now();
  try {
    const verdictRes = await streamAnyRouteTurnPure({
      ...env,
      sel: effectiveJudgeSel,
      routeOverride: effectiveJudgeRoute,
      systemPrompt: judgeSys,
      userPrompt: judgeUser,
      signal,
      onThinking: (d) => patchVerdict((v) => ({ ...v, thinking: v.thinking + d })),
      onDelta: (d) => patchVerdict((v) => ({ ...v, buffer: v.buffer + d })),
    });
    setArenaState((cur) => {
      if (!cur?.debate?.verdict) return cur;
      return {
        ...cur,
        debate: {
          ...cur.debate,
          phase: 'complete',
          verdict: {
            ...cur.debate.verdict,
            buffer: cur.debate.verdict.buffer || verdictRes.text,
            thinking: cur.debate.verdict.thinking || verdictRes.thinking,
            streaming: false,
            latencyMs: verdictRes.latencyMs,
            engine: verdictRes.engine,
            inputTokens: verdictRes.inputTokens,
            outputTokens: verdictRes.outputTokens,
          },
        },
      };
    });
  } catch (err) {
    setArenaState((cur) => {
      if (!cur?.debate?.verdict) return cur;
      return {
        ...cur,
        debate: {
          ...cur.debate,
          phase: 'error',
          verdict: {
            ...cur.debate.verdict,
            streaming: false,
            latencyMs: Math.round(performance.now() - judgeStarted),
            error: err instanceof Error ? err.message : 'Synthesis failed',
          },
        },
      };
    });
  }
}

export async function adoptConsensusVerdictPure<TTool>(params: {
  arenaState: ArenaState<TTool>;
  activeHarness: string;
  locale?: string;
  isZh?: boolean;
  setArenaState: React.Dispatch<React.SetStateAction<ArenaState<TTool> | null>>;
  loadDetail: (id: string) => Promise<void>;
  setWallet: (w: AccountWalletView) => void;
  onSessionsMutated?: () => void;
}): Promise<void> {
  const { arenaState, activeHarness, locale, isZh, setArenaState, loadDetail, setWallet, onSessionsMutated } =
    params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');
  const debate = arenaState.debate;
  const verdict = debate?.verdict;
  if (!debate || !verdict || !verdict.buffer.trim()) return;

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

  const totalInputTokens =
    arenaState.left.inputTokens +
    arenaState.right.inputTokens +
    debate.critiqueA.inputTokens +
    debate.critiqueB.inputTokens +
    verdict.inputTokens;
  const totalOutputTokens =
    arenaState.left.outputTokens +
    arenaState.right.outputTokens +
    debate.critiqueA.outputTokens +
    debate.critiqueB.outputTokens +
    verdict.outputTokens;

  await apiRequest(`/api/v1/sessions/${arenaState.sessionId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      role: 'assistant',
      harnessKind: activeHarness,
      senderName: `${translate(effLocale, 'ws.debate.councilBadge')} · ${verdict.label}`,
      contentText: mergeThinkingIntoContent(verdict.thinking, verdict.buffer),
      usageJson: JSON.stringify({
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        engine: 'consensus-debate',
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

export type _KeepSessionMessageImport = SessionMessage;
