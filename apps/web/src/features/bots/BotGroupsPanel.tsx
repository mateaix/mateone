import { CompanionAvatar } from './CompanionAvatar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Play,
  Plus,
  Send,
  Square,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { collabHubApi, type BotGroupGovernance } from '../../lib/collabHubApi';
import { getConnectionConfig } from '../../lib/connection';
import { isolateSessionWorktree } from '../../lib/engineeringApi';
import {
  discoverLocalModelsDualPlane,
  probeLocalServices,
  streamLocalCliTurn,
  streamLocalModelChat,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { UiEmptyState, UiInput, UiSelect } from '../../components/ui';
import { readJsonMap, readLocalCliPrefs, PREF_HIDDEN_KEY } from '../models/modelPrefs';
import { buildCliCompanionPrompt, resolveCompanionExecution } from '../workspace/companionExecution';
import type { MemorySummary, SkillSummary } from '../workspace/composerPalette';
import { resolveRouteForSelectionPure } from '../workspace/workspaceRouting';
import {
  DEFAULT_CWD,
  formatFallbackSelectionLabel,
  type CustomProviderOption,
  type DiscoveredLocalModel,
  type SessionMessage,
} from '../workspace/workspaceTypes';
import { BotGroupCreateModal } from './BotGroupCreateModal';
import { BotGroupGovernanceBar, defaultGroupGovernance } from './BotGroupGovernanceBar';
import {
  normalizeBotProfile,
  type BotGroup,
  type BotGroupMember,
  type BotGroupMessage,
  type BotGroupPlanWithSteps,
  type NormalizedBotProfile,
  type RawBotProfile,
} from './companionTypes';

interface LiveGroupSpeaker {
  botId: string;
  name: string;
  emoji: string | null;
  color: string;
  buffer: string;
  engine: string;
}

export function BotGroupsPanel({
  bots,
  isZh,
}: {
  bots: RawBotProfile[];
  isZh: boolean;
}) {
  const [groups, setGroups] = useState<BotGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [members, setMembers] = useState<BotGroupMember[]>([]);
  const [messages, setMessages] = useState<BotGroupMessage[]>([]);
  const [plans, setPlans] = useState<BotGroupPlanWithSteps[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [addMemberBotId, setAddMemberBotId] = useState('');
  const [draft, setDraft] = useState('');
  const [runningSpeakers, setRunningSpeakers] = useState<Record<string, LiveGroupSpeaker>>({});
  const [runningStepId, setRunningStepId] = useState<string | null>(null);
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [planTitle, setPlanTitle] = useState('');
  const [planSteps, setPlanSteps] = useState<Array<{ description: string; assigneeBotId: string }>>([
    { description: '', assigneeBotId: '' },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [governance, setGovernance] = useState<BotGroupGovernance | null>(null);

  const [cliHarnesses, setCliHarnesses] = useState<LocalCliHarnessInfo[]>([]);
  const [localModels, setLocalModels] = useState<DiscoveredLocalModel[]>([]);
  const [providers, setProviders] = useState<CustomProviderOption[]>([]);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [memories, setMemories] = useState<MemorySummary[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const normalizedBots = useMemo(
    () => bots.map((b) => normalizeBotProfile(b)),
    [bots],
  );
  const botMap = useMemo(() => {
    const m = new Map<string, NormalizedBotProfile>();
    for (const b of normalizedBots) m.set(b.id, b);
    return m;
  }, [normalizedBots]);

  const cliPrefsMap = useMemo(() => readLocalCliPrefs(), []);
  const hiddenModelMap = useMemo(() => readJsonMap<Record<string, boolean>>(PREF_HIDDEN_KEY, {}), []);

  useEffect(() => {
    void Promise.all([
      probeLocalServices().catch(() => ({ harnesses: [] })),
      discoverLocalModelsDualPlane().then((r) => r.report).catch(() => ({ models: [] })),
      apiRequest<{ customProviders?: CustomProviderOption[] }>('/api/v1/models/catalog').catch(() => ({ customProviders: [] })),
      apiRequest<SkillSummary[]>('/api/v1/skills').catch(() => []),
      apiRequest<MemorySummary[]>('/api/v1/memory').catch(() => []),
    ]).then(([probe, disc, cat, sk, mem]) => {
      if (probe.harnesses) setCliHarnesses(probe.harnesses);
      setLocalModels(disc.models ?? []);
      setProviders((cat.customProviders ?? []).filter((p) => p.enabled));
      setSkills(sk);
      setMemories(mem);
    });
  }, []);

  const loadGroups = useCallback(async () => {
    const list = await apiRequest<BotGroup[]>('/api/v1/bot-groups').catch(() => []);
    setGroups(list);
    const params = new URLSearchParams(window.location.search);
    const requestedGroupId = params.get('group');
    setSelectedGroupId((cur) => {
      if (requestedGroupId && list.some((g) => g.id === requestedGroupId)) return requestedGroupId;
      if (cur && list.some((g) => g.id === cur)) return cur;
      return list[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('newGroup') === '1') {
      setCreateOpen(true);
    }
  }, []);

  const loadGroupDetail = useCallback(async (gid: string) => {
    const [mList, msgList, planList] = await Promise.all([
      apiRequest<BotGroupMember[]>(`/api/v1/bot-groups/${encodeURIComponent(gid)}/members`).catch(() => []),
      apiRequest<BotGroupMessage[]>(`/api/v1/bot-groups/${encodeURIComponent(gid)}/messages`).catch(() => []),
      apiRequest<BotGroupPlanWithSteps[]>(`/api/v1/bot-groups/${encodeURIComponent(gid)}/plans`).catch(() => []),
    ]);
    setMembers(mList);
    setMessages(msgList);
    setPlans(planList);
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (!selectedGroupId) {
      setMembers([]);
      setMessages([]);
      setPlans([]);
      setGovernance(null);
      return;
    }
    void loadGroupDetail(selectedGroupId);
    void collabHubApi
      .getGroupGovernance(selectedGroupId)
      .then(setGovernance)
      .catch(() => setGovernance(defaultGroupGovernance(selectedGroupId)));
  }, [selectedGroupId, loadGroupDetail]);

  const memberBots = useMemo(
    () =>
      members
        .map((m) => botMap.get(m.botId))
        .filter((b): b is NormalizedBotProfile => Boolean(b)),
    [members, botMap],
  );

  const nonMemberBots = useMemo(
    () => normalizedBots.filter((b) => !members.some((m) => m.botId === b.id)),
    [normalizedBots, members],
  );

  useEffect(() => {
    setAddMemberBotId(nonMemberBots[0]?.id ?? '');
  }, [nonMemberBots]);

  const resolveRoute = useCallback(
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

  const describeSel = useCallback(
    (sel: string) => {
      if (sel === 'auto') return isZh ? '自动路由' : 'Auto';
      return formatFallbackSelectionLabel(sel);
    },
    [isZh],
  );

  const runCompanionReply = async (
    gid: string,
    targetBot: NormalizedBotProfile,
    userPrompt: string,
    historyMsgs: BotGroupMessage[],
    signal: AbortSignal,
  ) => {
    const exec = resolveCompanionExecution({
      bot: {
        ...targetBot.raw,
        rolePrompt: targetBot.rolePrompt,
      },
      explicit: true,
      baseRoute: { route: 'auto' },
      baseSelection: 'auto',
      cliHarnesses,
      cliPrefsMap,
      workspaceRoot: DEFAULT_CWD,
      skills,
      memories,
      resolveRoute,
      describeSelectionLabel: describeSel,
      isZh,
    });

    setRunningSpeakers((prev) => ({
      ...prev,
      [targetBot.id]: {
        botId: targetBot.id,
        name: targetBot.name,
        emoji: targetBot.avatar.emoji,
        color: targetBot.avatar.color,
        buffer: '',
        engine: exec.routeBadge,
      },
    }));

    const priorMsgs: SessionMessage[] = historyMsgs.slice(-10).map((gm, idx) => ({
      id: gm.id,
      sessionId: gid,
      seq: idx + 1,
      role: gm.senderType === 'bot' ? 'assistant' : 'user',
      harnessKind: null,
      senderName: gm.senderType === 'bot' ? (botMap.get(gm.senderId)?.name ?? gm.senderId) : 'User',
      contentText: gm.contentText,
      usageJson: gm.metadataJson,
      createdAt: gm.createdAt,
    }));

    const groupRule = isZh
      ? `\n[群聊协作上下文]\n当前位于智能体协作群中，成员包含：${memberBots.map((m) => m.name).join('、')}。请以「${targetBot.name}」的身份简洁直接回复，与团队对齐。`
      : `\n[Group Collaboration Context]\nYou are inside a companion group with: ${memberBots.map((m) => m.name).join(', ')}. Reply directly AS "${targetBot.name}".`;

    const fullSysPrompt = `${exec.systemPrompt}${groupRule}`;
    let finalOutput = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let engineName = exec.routeBadge;

    try {
      if (exec.effectiveRoute.route === 'cli' && exec.effectiveRoute.cliHarnessKind) {
        const cliKind = exec.effectiveRoute.cliHarnessKind;
        const pref = cliPrefsMap[cliKind];
        const credMode = pref?.credentialMode === 'bridge' ? 'bridge' : 'native';
        const recentTranscript = priorMsgs
          .slice(-6)
          .map((m) => `${m.senderName ?? 'User'}: ${(m.contentText ?? '').slice(0, 600)}`)
          .join('\n');
        const body = recentTranscript
          ? `${recentTranscript}\n\n${userPrompt}`
          : userPrompt;
        const cliSummary = await streamLocalCliTurn(
          {
            harnessKind: cliKind,
            cwd: exec.workspaceOverride || DEFAULT_CWD,
            prompt: buildCliCompanionPrompt(fullSysPrompt, body),
            interactivePermissions: false,
            model: exec.modelOverride || pref?.defaultModel || undefined,
            binaryPath: pref?.customBinaryPath?.trim() || undefined,
            permissionMode: exec.permissionOverride ?? 'default',
            credentialMode: credMode,
            baseUrl: credMode === 'bridge' ? getConnectionConfig().localBridgeUrl : undefined,
            signal,
          },
          {
            onDelta: (delta) => {
              finalOutput += delta;
              setRunningSpeakers((prev) =>
                prev[targetBot.id]
                  ? { ...prev, [targetBot.id]: { ...prev[targetBot.id], buffer: prev[targetBot.id].buffer + delta } }
                  : prev,
              );
            },
          },
        );
        finalOutput = finalOutput || cliSummary.finalText;
        inputTokens = cliSummary.inputTokens;
        outputTokens = cliSummary.outputTokens;
        engineName = `local-cli/${cliKind}`;
      } else if (exec.effectiveRoute.route === 'local' && exec.effectiveRoute.localBaseUrl && exec.effectiveRoute.modelId) {
        const res = await streamLocalModelChat({
          baseUrl: exec.effectiveRoute.localBaseUrl,
          model: exec.modelOverride || exec.effectiveRoute.modelId,
          messages: [
            { role: 'system', content: fullSysPrompt },
            ...priorMsgs.map((m) => ({
              role: m.role === 'assistant' ? 'assistant' : 'user',
              content: m.contentText ?? '',
            })),
            { role: 'user', content: userPrompt ?? '' },
          ],
          signal,
          onDelta: (delta) => {
            finalOutput += delta;
            setRunningSpeakers((prev) =>
              prev[targetBot.id]
                ? { ...prev, [targetBot.id]: { ...prev[targetBot.id], buffer: prev[targetBot.id].buffer + delta } }
                : prev,
            );
          },
        });
        finalOutput = finalOutput || res.content;
        inputTokens = res.inputTokens;
        outputTokens = res.outputTokens;
        engineName = res.engine;
      } else {
        throw new Error(
          isZh
            ? `伙伴「${targetBot.name}」未匹配到可用的本地 CLI 或本地模型，请先在设置中绑定可用引擎。`
            : `No ready local CLI or model available for "${targetBot.name}".`,
        );
      }

      if (finalOutput.trim()) {
        const savedBotMsg = await apiRequest<BotGroupMessage>(
          `/api/v1/bot-groups/${encodeURIComponent(gid)}/messages`,
          {
            method: 'POST',
            body: JSON.stringify({
              senderType: 'bot',
              senderId: targetBot.id,
              contentText: finalOutput.trim(),
              metadataJson: JSON.stringify({
                companionName: targetBot.name,
                engine: engineName,
                inputTokens,
                outputTokens,
              }),
            }),
          },
        );
        setMessages((prev) => [...prev, savedBotMsg]);
        void collabHubApi
          .recordGroupTurn(gid, false)
          .then(setGovernance)
          .catch(() => {});
      }
    } finally {
      setRunningSpeakers((prev) => {
        const copy = { ...prev };
        delete copy[targetBot.id];
        return copy;
      });
    }
  };

  const resolveMentionTargets = (text: string): NormalizedBotProfile[] => {
    const activeMembers = memberBots.filter((b) => b.avatar.status === 'active');
    if (/@(all|全体|全体伙伴)\b/i.test(text) || /@(all|全体|全体伙伴)(?=\s|$)/i.test(text)) {
      return activeMembers;
    }
    const matched = activeMembers.filter((b) => text.includes(`@${b.name}`));
    if (matched.length > 0) return matched;
    if (governance?.unmentionedPolicy === 'mentions_only') {
      return [];
    }
    return activeMembers.length > 0 ? [activeMembers[0]] : [];
  };

  const handleSendGroupMessage = async () => {
    if (!selectedGroupId || !draft.trim() || Object.keys(runningSpeakers).length > 0) return;
    if (governance?.pausedForContinue) {
      setError(
        isZh
          ? '本轮协作已达到防刷屏熔断上限，请先点击上方“继续讨论”后再发送消息。'
          : 'Round limit reached; click "Continue Discussion" above before dispatching.',
      );
      return;
    }
    const text = draft.trim();
    setDraft('');
    setError(null);
    const savedUser = await apiRequest<BotGroupMessage>(
      `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({
          senderType: 'user',
          senderId: 'user',
          contentText: text,
          metadataJson: '{}',
        }),
      },
    );
    const nextHistory = [...messages, savedUser];
    setMessages(nextHistory);

    const targets = resolveMentionTargets(text);
    if (targets.length === 0) return;

    void collabHubApi
      .recordGroupTurn(selectedGroupId, true)
      .then(setGovernance)
      .catch(() => {});

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await Promise.all(
        targets.map((bot) => runCompanionReply(selectedGroupId, bot, text, nextHistory, controller.signal)),
      );
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setError(e instanceof Error ? e.message : 'Group execution failed');
      }
    } finally {
      abortRef.current = null;
    }
  };

  const handleCreatePlan = async () => {
    if (!selectedGroupId || !planTitle.trim()) return;
    const validSteps = planSteps.filter((s) => s.description.trim());
    if (validSteps.length === 0) return;
    const created = await apiRequest<BotGroupPlanWithSteps>(
      `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/plans`,
      {
        method: 'POST',
        body: JSON.stringify({
          title: planTitle.trim(),
          steps: validSteps.map((s) => ({
            description: s.description.trim(),
            assigneeBotId: s.assigneeBotId || memberBots[0]?.id || null,
          })),
        }),
      },
    );
    setPlans((prev) => [created, ...prev]);
    setPlanTitle('');
    setPlanSteps([{ description: '', assigneeBotId: memberBots[0]?.id ?? '' }]);
    setShowPlanForm(false);
  };

  const handleRunPlanStep = async (
    planId: string,
    stepId: string,
    description: string,
    assigneeBotId: string | null,
    handoffDepth = 0,
  ) => {
    if (!selectedGroupId || (handoffDepth === 0 && runningStepId)) return;
    const bot =
      (assigneeBotId ? botMap.get(assigneeBotId) : undefined) ??
      memberBots.find((b) => b.avatar.status === 'active') ??
      memberBots[0];
    if (!bot) return;

    setRunningStepId(stepId);
    setError(null);
    await apiRequest(
      `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/plans/${encodeURIComponent(planId)}/steps/${encodeURIComponent(stepId)}`,
      { method: 'PUT', body: JSON.stringify({ status: 'RUNNING' }) },
    ).catch(() => null);
    await loadGroupDetail(selectedGroupId);

    let worktreeNote = '';
    if (governance?.autoWorktreePerStep && governance.projectDir?.trim()) {
      try {
        const wt = await isolateSessionWorktree(
          governance.projectDir.trim(),
          `grp-step-${stepId.slice(-6)}`,
        );
        worktreeNote = `\n[Worktree: ${wt.path}]`;
      } catch {
        // fallback gracefully if repo has no git worktree support
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    let stepSucceeded = false;
    try {
      const stepPrompt = isZh
        ? `[协作计划步骤执行]\n请完成以下分配给你的步骤并给出清晰结果：${worktreeNote}\n${description}`
        : `[Collaborative Plan Step]\nComplete your assigned step cleanly:${worktreeNote}\n${description}`;
      await runCompanionReply(selectedGroupId, bot, stepPrompt, messages, controller.signal);
      await apiRequest(
        `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/plans/${encodeURIComponent(planId)}/steps/${encodeURIComponent(stepId)}`,
        { method: 'PUT', body: JSON.stringify({ status: 'COMPLETED' }) },
      );
      stepSucceeded = true;
    } catch (e) {
      await apiRequest(
        `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/plans/${encodeURIComponent(planId)}/steps/${encodeURIComponent(stepId)}`,
        { method: 'PUT', body: JSON.stringify({ status: 'FAILED' }) },
      ).catch(() => null);
      setError(e instanceof Error ? e.message : 'Step execution failed');
    } finally {
      abortRef.current = null;
      setRunningStepId(null);
      await loadGroupDetail(selectedGroupId);
    }

    if (stepSucceeded && governance?.stepHandoffs && handoffDepth < 8) {
      const refreshedPlans = await apiRequest<BotGroupPlanWithSteps[]>(
        `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/plans`,
      ).catch(() => []);
      const targetPlan = refreshedPlans.find((p) => p.plan.id === planId);
      const nextStep = targetPlan?.steps.find((s) => s.status === 'PENDING' && Boolean(s.assigneeBotId));
      if (nextStep) {
        await handleRunPlanStep(
          planId,
          nextStep.id,
          nextStep.description,
          nextStep.assigneeBotId,
          handoffDepth + 1,
        );
      }
    }
  };

  const currentGroup = groups.find((g) => g.id === selectedGroupId) ?? null;
  const activeSpeakersList = Object.values(runningSpeakers);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
          {isZh
            ? '在群聊中同时召唤多个智能体伙伴，用 @伙伴名 或 @all 并行讨论并逐步执行协作计划。'
            : 'Coordinate multiple companions in one shared thread using @Name or @all and tracked multi-step plans.'}
        </p>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{isZh ? '新建协作群' : 'New Group'}</span>
        </button>
      </div>

      {groups.length === 0 ? (
        <UiEmptyState
          icon={<Users className="h-6 w-6" />}
          title={isZh ? '还没有伙伴协作群' : 'No Companion Groups Yet'}
          description={
            isZh
              ? '创建一个协作群，拉入架构顾问、PR 守护者等伙伴协同工作。'
              : 'Create a group and add your companions to collaborate with @mentions and plans.'
          }
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '新建协作群' : 'Create Group'}</span>
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)_290px]">
          {/* Left: Groups & Members */}
          <div className="space-y-4 rounded-2xl border p-3" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}>
            <div className="space-y-1">
              <div className="px-1 text-[11px] font-semibold uppercase" style={{ color: 'var(--mo-fg-muted)' }}>
                {isZh ? '协作群列表' : 'Groups'}
              </div>
              {groups.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between gap-1 rounded-xl px-2.5 py-1.5 text-xs"
                  style={{
                    backgroundColor: g.id === selectedGroupId ? 'var(--mo-bg-elevated)' : 'transparent',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedGroupId(g.id)}
                    className="min-w-0 flex-1 cursor-pointer truncate text-left font-medium"
                  >
                    {g.name}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/v1/bot-groups/${encodeURIComponent(g.id)}`, { method: 'DELETE' });
                      await loadGroups();
                    }}
                    className="cursor-pointer rounded p-1 opacity-60 hover:text-red-500 hover:opacity-100"
                    aria-label={`Delete ${g.name}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="px-1 text-[11px] font-semibold uppercase" style={{ color: 'var(--mo-fg-muted)' }}>
                {isZh ? `群成员 (${memberBots.length})` : `Members (${memberBots.length})`}
              </div>
              <div className="space-y-1">
                {memberBots.map((mb) => {
                  return (
                    <div key={mb.id} className="flex items-center justify-between gap-1.5 rounded-lg px-1.5 py-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setDraft((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}@${mb.name} `)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                        title={isZh ? '点击在输入框 @提及' : 'Click to @mention'}
                      >
                        <span
                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                        >
                          <CompanionAvatar emoji={mb.avatar.emoji} color={mb.avatar.color} name={mb.name} />
                        </span>
                        <span className="truncate font-medium">{mb.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!selectedGroupId) return;
                          await apiRequest(
                            `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/members/${encodeURIComponent(mb.id)}`,
                            { method: 'DELETE' },
                          );
                          await loadGroupDetail(selectedGroupId);
                        }}
                        className="cursor-pointer text-[10px] opacity-60 hover:text-red-500 hover:opacity-100"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>

              {nonMemberBots.length > 0 && selectedGroupId && (
                <div className="flex items-center gap-1.5 pt-1">
                  <div className="min-w-0 flex-1">
                    <UiSelect
                      variant="field"
                      ariaLabel="Add Group Member"
                      value={addMemberBotId}
                      onChange={setAddMemberBotId}
                      options={nonMemberBots.map((b) => ({ value: b.id, label: b.name }))}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!addMemberBotId) return;
                      await apiRequest(
                        `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/members`,
                        { method: 'POST', body: JSON.stringify({ botId: addMemberBotId, role: 'member' }) },
                      );
                      await loadGroupDetail(selectedGroupId);
                    }}
                    className="mo-hover inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                    title={isZh ? '加入成员' : 'Add Member'}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Center: Group Chat Timeline & Composer */}
          <div
            className="flex h-[560px] flex-col rounded-2xl border"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
          >
            <div className="flex items-center justify-between border-b px-4 py-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div>
                <div className="text-xs font-semibold">{currentGroup?.name}</div>
                {currentGroup?.description && (
                  <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {currentGroup.description}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDraft((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}@all `)}
                className="mo-hover cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                @all
              </button>
            </div>

            {selectedGroupId && (
              <BotGroupGovernanceBar
                groupId={selectedGroupId}
                governance={governance ?? defaultGroupGovernance(selectedGroupId)}
                isZh={isZh}
                onUpdate={async (next) => {
                  const saved = await collabHubApi.updateGroupGovernance(selectedGroupId, next);
                  setGovernance(saved);
                }}
                onContinueRound={async () => {
                  const next = await collabHubApi.continueGroupRound(selectedGroupId);
                  setGovernance(next);
                  setError(null);
                }}
              />
            )}

            {error && (
              <div className="mx-4 mt-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[11px] text-red-500">
                {error}
              </div>
            )}

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {messages.length === 0 && activeSpeakersList.length === 0 && (
                <div className="py-12 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  {isZh
                    ? '发送一条消息开始协作，例如：@架构顾问 评估当前目录结构，或 @all 并行讨论'
                    : 'Start collaborating by mentioning @CompanionName or @all'}
                </div>
              )}
              {messages.map((m) => {
                const isUser = m.senderType === 'user';
                const botInfo = !isUser ? botMap.get(m.senderId) : null;
                let meta: { engine?: string; inputTokens?: number; outputTokens?: number } = {};
                try {
                  meta = JSON.parse(m.metadataJson || '{}');
                } catch {
                  meta = {};
                }
                return (
                  <div key={m.id} className={`flex ${isUser ? 'justify-end' : 'items-start gap-2.5'}`}>
                    {!isUser && (
                      <div
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                      >
                        <CompanionAvatar emoji={botInfo?.avatar.emoji} color={botInfo?.avatar.color} name={botInfo?.name ?? m.senderId} />
                      </div>
                    )}
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs ${isUser ? 'border' : 'flex-1'}`}
                      style={{
                        backgroundColor: isUser ? 'var(--mo-bg-elevated)' : 'transparent',
                        borderColor: 'var(--mo-border-default)',
                      }}
                    >
                      {!isUser && (
                        <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-semibold">{botInfo?.name ?? m.senderId}</span>
                          {meta.engine && (
                            <span
                              className="rounded-full px-1.5 py-px font-mono text-[10px]"
                              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                            >
                              {meta.engine}
                            </span>
                          )}
                        </div>
                      )}
                      {isUser ? (
                        <div className="whitespace-pre-wrap leading-relaxed">{m.contentText}</div>
                      ) : (
                        <RichAnswerCard content={m.contentText} />
                      )}
                    </div>
                  </div>
                );
              })}

              {activeSpeakersList.map((sp) => {
                return (
                  <div key={sp.botId} className="flex items-start gap-2.5">
                    <div
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                    >
                      <CompanionAvatar emoji={sp.emoji} color={sp.color} name={sp.name} />
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="mb-1 flex items-center gap-1.5 text-[11px]">
                        <span className="font-semibold">{sp.name}</span>
                        <span className="animate-pulse text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {sp.engine} · {isZh ? '生成中...' : 'Thinking...'}
                        </span>
                      </div>
                      {sp.buffer ? <RichAnswerCard content={sp.buffer} isStreaming /> : null}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="border-t p-3" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="mb-1.5 flex flex-wrap gap-1">
                {memberBots.map((mb) => (
                  <button
                    key={mb.id}
                    type="button"
                    onClick={() => setDraft((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}@${mb.name} `)}
                    className="mo-hover cursor-pointer rounded-full border px-2 py-0.5 text-[10px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    @{mb.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <UiInput
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendGroupMessage();
                    }
                  }}
                  placeholder={isZh ? '输入消息，使用 @伙伴名 或 @all 召唤回复...' : 'Message group (@Name or @all)...'}
                />
                {activeSpeakersList.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    aria-label="Stop"
                  >
                    <Square className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!draft.trim()}
                    onClick={() => void handleSendGroupMessage()}
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full disabled:opacity-40"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    aria-label="Send"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Group Collaborative Plans */}
          <div
            className="space-y-3 rounded-2xl border p-3"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <ClipboardList className="h-3.5 w-3.5" />
                <span>{isZh ? '群体协作计划' : 'Action Plans'}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPlanForm((v) => !v)}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <Plus className="h-3 w-3" />
                <span>{isZh ? '新建计划' : 'New Plan'}</span>
              </button>
            </div>

            {showPlanForm && (
              <div className="space-y-2 rounded-xl border p-2.5 text-xs" style={{ borderColor: 'var(--mo-border-default)' }}>
                <UiInput
                  value={planTitle}
                  onChange={(e) => setPlanTitle(e.target.value)}
                  placeholder={isZh ? '计划标题（如：API 审查与加固）' : 'Plan title...'}
                />
                {planSteps.map((st, idx) => (
                  <div key={idx} className="space-y-1">
                    <UiInput
                      value={st.description}
                      onChange={(e) =>
                        setPlanSteps((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row)),
                        )
                      }
                      placeholder={isZh ? `步骤 ${idx + 1} 描述...` : `Step ${idx + 1}...`}
                    />
                    {memberBots.length > 0 && (
                      <UiSelect
                        variant="field"
                        ariaLabel={`Assignee ${idx + 1}`}
                        value={st.assigneeBotId || memberBots[0].id}
                        onChange={(val) =>
                          setPlanSteps((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, assigneeBotId: val } : row)),
                          )
                        }
                        options={memberBots.map((m) => ({ value: m.id, label: m.name }))}
                      />
                    )}
                  </div>
                ))}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setPlanSteps((prev) => [
                        ...prev,
                        { description: '', assigneeBotId: memberBots[0]?.id ?? '' },
                      ])
                    }
                    className="mo-hover cursor-pointer text-[11px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    + {isZh ? '添加步骤' : 'Add Step'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCreatePlan()}
                    className="cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                  >
                    {isZh ? '保存计划' : 'Create'}
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2.5 overflow-y-auto">
              {plans.length === 0 ? (
                <p className="py-6 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {isZh ? '暂无协作计划，可拆分任务并指派不同伙伴执行。' : 'Create a plan to delegate steps to companions.'}
                </p>
              ) : (
                plans.map(({ plan, steps }) => (
                  <div
                    key={plan.id}
                    className="space-y-2 rounded-xl border p-2.5 text-xs"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">{plan.title}</span>
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {plan.status}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {steps.map((st) => {
                        const assignee = st.assigneeBotId ? botMap.get(st.assigneeBotId) : null;
                        const isDone = st.status === 'COMPLETED';
                        const isRunning = runningStepId === st.id || st.status === 'RUNNING';
                        return (
                          <div
                            key={st.id}
                            className="flex items-start justify-between gap-2 rounded-lg border px-2 py-1.5"
                            style={{ borderColor: 'var(--mo-border-default)' }}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] leading-snug">
                                {st.seq}. {st.description}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                <span>{assignee?.name ?? (isZh ? '自动指派' : 'Auto')}</span>
                                <span>·</span>
                                <span>{st.status}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={Boolean(runningStepId)}
                              onClick={() =>
                                void handleRunPlanStep(plan.id, st.id, st.description, st.assigneeBotId)
                              }
                              className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px] disabled:opacity-40"
                              style={{ borderColor: 'var(--mo-border-default)' }}
                              title={isZh ? '执行此步骤' : 'Run Step'}
                            >
                              {isDone ? (
                                <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Play className="h-2.5 w-2.5" />
                              )}
                              <span>
                                {isRunning ? '...' : isDone ? (isZh ? '重跑' : 'Re-run') : isZh ? '执行' : 'Run'}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <BotGroupCreateModal
        open={createOpen}
        bots={bots}
        isZh={isZh}
        onClose={() => setCreateOpen(false)}
        onCreated={async (grp) => {
          await loadGroups();
          setSelectedGroupId(grp.id);
        }}
      />
    </div>
  );
}
