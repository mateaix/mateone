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
  isZh: boolean;
}

export function buildCrossCritiquePrompt(params: {
  originalPrompt: string;
  selfLabel: string;
  selfAnswer: string;
  peerLabel: string;
  peerAnswer: string;
  isZh: boolean;
}): { systemPrompt: string; userPrompt: string } {
  const { originalPrompt, selfLabel, selfAnswer, peerLabel, peerAnswer, isZh } = params;
  if (isZh) {
    return {
      systemPrompt:
        '你是多智能体共识委员会中的审稿专家。请直接、客观、简明地审查对方回答，输出不超过 220 字，避免客套话。',
      userPrompt: `原始问题：
${originalPrompt}

你的方案（${selfLabel}）：
${selfAnswer.slice(0, 1800)}

对方方案（${peerLabel}）：
${peerAnswer.slice(0, 1800)}

请仅用 3 条简短要点给出交叉质询结论：
1. 对方优势与双方共识：
2. 对方盲区、遗漏或潜在风险：
3. 应保留并融合到最终答案的关键修正：`,
    };
  }
  return {
    systemPrompt:
      'You are an adversarial peer reviewer on a multi-agent consensus council. Be direct, rigorous, and concise (under 180 words).',
    userPrompt: `Original Prompt:
${originalPrompt}

Your Proposal (${selfLabel}):
${selfAnswer.slice(0, 1800)}

Peer Proposal (${peerLabel}):
${peerAnswer.slice(0, 1800)}

Provide a concise 3-bullet cross-critique:
1. Shared Strengths & Consensus:
2. Blind Spots, Gaps, or Risks in Peer Proposal:
3. Key Improvement to Merge into Final Verdict:`,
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
  isZh: boolean;
}): { systemPrompt: string; userPrompt: string } {
  const {
    originalPrompt,
    labelA,
    answerA,
    critiqueBByA,
    labelB,
    answerB,
    critiqueAByB,
    isZh,
  } = params;
  if (isZh) {
    return {
      systemPrompt:
        '你是多智能体共识仲裁官（Arbiter）。请综合 A、B 两轮提案与相互质询，消弭分歧、修正错误，给出用户可直接使用的最高质量最终裁决。使用简洁清晰的 Markdown 输出。',
      userPrompt: `原始问题：
${originalPrompt}

---
[A 提案 · ${labelA}]
${answerA.slice(0, 2000)}

[A 对 B 的质询]
${critiqueBByA.slice(0, 900) || '(无质询输出)'}

---
[B 提案 · ${labelB}]
${answerB.slice(0, 2000)}

[B 对 A 的质询]
${critiqueAByB.slice(0, 900) || '(无质询输出)'}

请按以下 4 个小节输出最终共识裁决：
### 核心共识
### 分歧裁决
### 最终综合方案
### 评分与推荐
（简短给出 A 与 B 的相对评分及综合依据）`,
    };
  }
  return {
    systemPrompt:
      'You are the Arbiter of a multi-agent Consensus Council. Synthesize both proposals and cross-critiques into one authoritative, verified final answer using clean Markdown.',
    userPrompt: `Original Prompt:
${originalPrompt}

---
[Proposal A · ${labelA}]
${answerA.slice(0, 2000)}

[A's Critique of B]
${critiqueBByA.slice(0, 900) || '(none)'}

---
[Proposal B · ${labelB}]
${answerB.slice(0, 2000)}

[B's Critique of A]
${critiqueAByB.slice(0, 900) || '(none)'}

Synthesize the final Consensus Verdict using these 4 Markdown sections:
### Shared Consensus
### Key Disagreements & Resolution
### Synthesized Consensus Answer
### Scores & Verdict`,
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
    isZh,
    onThinking,
    onDelta,
  } = params;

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
    throw new Error(
      isZh
        ? '当前处于纯本地离线模式：请启动 Ollama / Magpie、授权本地 CLI，或在「模型供应商」中添加自定义 BYOK API。'
        : 'Offline Local Mode: start Ollama/Magpie, sign in to a local CLI, or add a BYOK API provider in Model Providers.',
    );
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
  isZh: boolean;
  setArenaState: React.Dispatch<React.SetStateAction<ArenaState<TTool> | null>>;
  loadDetail: (id: string) => Promise<void>;
  setWallet: (w: AccountWalletView) => void;
  onSessionsMutated?: () => void;
}): Promise<void> {
  const { arenaState, activeHarness, isZh, setArenaState, loadDetail, setWallet, onSessionsMutated } =
    params;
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
      senderName: `${isZh ? '共识裁决' : 'Consensus Council'} · ${verdict.label}`,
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
