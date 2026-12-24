import { CompanionAvatar } from './CompanionAvatar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  ClipboardList,
  Download,
  ListChecks,
  MessageSquare,
  Play,
  RotateCcw,
  Plus,
  Search,
  Settings2,
  Square,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { collabHubApi, type BotGroupGovernance } from '../../lib/collabHubApi';
import { getConnectionConfig } from '../../lib/connection';
import { isolateSessionWorktree } from '../../lib/engineeringApi';
import {
  cancelLocalCliTurn,
  discoverLocalModelsDualPlane,
  probeLocalServices,
  streamLocalCliTurn,
  streamLocalModelChat,
  type LocalCliHarnessInfo,
} from '../../lib/localRuntime';
import { UiEmptyState, UiInput, UiSelect } from '../../components/ui';
import { formatToolCallDisplay } from '../workspace/toolCallDisplay';
import { BotGroupLiveSpeakerCard, type LiveGroupSpeaker } from './BotGroupLiveSpeakerCard';
import { BotGroupExecutionDrawer } from './BotGroupExecutionDrawer';
import { BotGroupMessageItem } from './BotGroupMessageItem';
import { BotGroupThreadDrawer } from './BotGroupThreadDrawer';
import { BotGroupComposer } from './BotGroupComposer';
import { filterGroupMessages, partitionGroupThreads } from './botGroupThreads';
import { formatGroupMinutesMarkdown, slugifyGroupFilename } from './groupMinutesExport';
import { resolveGroupBaseRoute } from './groupRouting';
import { downloadBlobFile } from '../workspace/messageShareExport';
import { copyTextToClipboard } from '../../lib/clipboard';
import { CompanionModelRecoveryBanner } from './CompanionModelRecoveryBanner';
import { GroupMemberQuickEditModal } from './GroupMemberQuickEditModal';
import { detectCompanionModelIssue } from './companionModelHealth';
import {
  GROUP_UNREAD_UPDATED_EVENT,
  cycleGroupNotificationMode,
  getGroupNotificationMode,
  hasSelfMention,
  markGroupRead,
  recordGroupIncomingMessage,
  type GroupNotificationMode,
  type GroupQuoteMeta,
} from './companionUxStore';
import { readJsonMap, readLocalCliPrefs, PREF_HIDDEN_KEY } from '../models/modelPrefs';
import { resolveCompanionExecution } from '../workspace/companionExecution';
import type { MemorySummary, SkillSummary } from '../workspace/composerPalette';
import { resolveRouteForSelectionPure } from '../workspace/workspaceRouting';
import {
  getStoredWorkspaceRoot,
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

interface FailedGroupReply {
  id: string;
  bot: NormalizedBotProfile;
  prompt: string;
  history: BotGroupMessage[];
  error: string;
  createdAt: number;
  quote: GroupQuoteMeta | null;
}

export function BotGroupsPanel({
  bots,
  onBotsMutated,
}: {
  bots: RawBotProfile[];
  isZh?: boolean;
  onBotsMutated?: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';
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
  const [replyQuote, setReplyQuote] = useState<GroupQuoteMeta | null>(null);
  const [failedReplies, setFailedReplies] = useState<FailedGroupReply[]>([]);
  const [traceTarget, setTraceTarget] = useState<{ msg: BotGroupMessage; bot: NormalizedBotProfile | null } | null>(null);
  const [editingMember, setEditingMember] = useState<NormalizedBotProfile | null>(null);
  const [notifyMode, setNotifyMode] = useState<GroupNotificationMode>('all');
  const [activeThreadRootId, setActiveThreadRootId] = useState<string | null>(null);
  const [roundtableMode, setRoundtableMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [senderFilter, setSenderFilter] = useState<string>('all');
  const [threadedOnly, setThreadedOnly] = useState(false);
  const [exportedMinutes, setExportedMinutes] = useState(false);
  const [runningPlanId, setRunningPlanId] = useState<string | null>(null);
  const selectedGroupIdRef = useRef<string | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const activeCliTurnIdsRef = useRef<Set<string>>(new Set());
  const [mentionsHint, setMentionsHint] = useState(false);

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
    selectedGroupIdRef.current = selectedGroupId;
    if (!selectedGroupId) {
      setMembers([]);
      setMessages([]);
      setPlans([]);
      setGovernance(null);
      setNotifyMode('all');
      return;
    }
    setNotifyMode(getGroupNotificationMode(selectedGroupId));
    setMentionsHint(false);
    markGroupRead(selectedGroupId);
    void loadGroupDetail(selectedGroupId);
    void collabHubApi
      .getGroupGovernance(selectedGroupId)
      .then(setGovernance)
      .catch(() => setGovernance(defaultGroupGovernance(selectedGroupId)));
  }, [selectedGroupId, loadGroupDetail]);

  useEffect(() => {
    const syncNotify = () => {
      if (selectedGroupIdRef.current) {
        setNotifyMode(getGroupNotificationMode(selectedGroupIdRef.current));
      }
    };
    window.addEventListener(GROUP_UNREAD_UPDATED_EVENT, syncNotify);
    return () => window.removeEventListener(GROUP_UNREAD_UPDATED_EVENT, syncNotify);
  }, []);

  const healthEnv = useMemo(
    () => ({ cliHarnesses, localModels, providers }),
    [cliHarnesses, localModels, providers],
  );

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
      if (sel === 'auto') return t('bots.groups.autoRoute');
      return formatFallbackSelectionLabel(sel);
    },
    [t],
  );

  const partitioned = useMemo(() => partitionGroupThreads(messages), [messages]);
  const filteredRoots = useMemo(
    () =>
      filterGroupMessages(partitioned.rootMessages, {
        query: searchQuery,
        senderId: senderFilter,
        threadedOnly,
        repliesByRootId: partitioned.repliesByRootId,
      }),
    [partitioned, searchQuery, senderFilter, threadedOnly],
  );
  const speakerLen = Object.values(runningSpeakers).reduce((n, s) => n + s.buffer.length, 0);
  useEffect(() => {
    if (!selectedGroupId || searchQuery.trim()) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [selectedGroupId, filteredRoots.length, failedReplies.length, speakerLen, searchQuery]);
  const activeThreadRoot = useMemo(() => (activeThreadRootId ? (messages.find((m) => m.id === activeThreadRootId) ?? null) : null), [activeThreadRootId, messages]);
  const activeThreadReplies = activeThreadRootId
    ? (partitioned.repliesByRootId[activeThreadRootId] ?? [])
    : [];

  const runCompanionReply = async (
    gid: string,
    targetBot: NormalizedBotProfile,
    userPrompt: string,
    historyMsgs: BotGroupMessage[],
    signal: AbortSignal,
    threadRootId?: string | null,
  ): Promise<string> => {
    const { baseSelection, baseRoute } = resolveGroupBaseRoute({
      cliHarnesses,
      cliPrefsMap,
      localModels,
      resolveRoute,
    });
    const exec = resolveCompanionExecution({
      bot: {
        ...targetBot.raw,
        rolePrompt: targetBot.rolePrompt,
      },
      explicit: true,
      baseRoute,
      baseSelection,
      cliHarnesses,
      cliPrefsMap,
      workspaceRoot: governance?.projectDir?.trim() || getStoredWorkspaceRoot(),
      skills,
      memories,
      resolveRoute,
      describeSelectionLabel: describeSel,
      locale,
    });
    const effectiveGroupCwd = governance?.projectDir?.trim() || exec.workspaceOverride || getStoredWorkspaceRoot();
    const startedAt = Date.now();
    let finalOutput = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let toolCount = 0;
    let cliTurnId: string | null = null;
    let engineName = exec.routeBadge;

    setRunningSpeakers((prev) => ({
      ...prev,
      [targetBot.id]: { botId: targetBot.id, name: targetBot.name, emoji: targetBot.avatar.emoji, color: targetBot.avatar.color, buffer: '', thinking: '', engine: exec.routeBadge, startedAt, activeTool: null, toolCount: 0 },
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

    const groupRule = t('bots.groups.groupRule', {
      members: memberBots.map((m) => m.name).join(', '),
      name: targetBot.name,
    });

    const fullSysPrompt = `${exec.systemPrompt}${groupRule}`;
    const persistBotMessage = async (stopped: boolean) => {
      if (!finalOutput.trim()) return;
      const savedBotMsg = await apiRequest<BotGroupMessage>(
        `/api/v1/bot-groups/${encodeURIComponent(gid)}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            threadRootId: threadRootId || undefined,
            senderType: 'bot',
            senderId: targetBot.id,
            contentText: finalOutput.trim(),
            metadataJson: JSON.stringify({ companionName: targetBot.name, engine: engineName, inputTokens, outputTokens, durationMs: Date.now() - startedAt, promptPreview: userPrompt.slice(0, 240), ...(stopped ? { stopped: true } : {}), ...(toolCount > 0 ? { toolCount } : {}) }),
          }),
        },
      );
      if (selectedGroupIdRef.current === gid) setMessages((prev) => [...prev, savedBotMsg]);
      if (selectedGroupIdRef.current !== gid || (typeof document !== 'undefined' && document.hidden)) {
        recordGroupIncomingMessage(gid, { mentionsMe: hasSelfMention(finalOutput) });
      }
    };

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
            cwd: effectiveGroupCwd,
            prompt: body,
            systemPrompt: fullSysPrompt,
            interactivePermissions: false,
            model: exec.modelOverride || pref?.defaultModel || undefined,
            binaryPath: pref?.customBinaryPath?.trim() || undefined,
            permissionMode: exec.permissionOverride ?? 'default',
            credentialMode: credMode,
            baseUrl: credMode === 'bridge' ? getConnectionConfig().localBridgeUrl : undefined,
            signal,
          },
          {
            onStart: (meta) => { cliTurnId = meta.turnId; activeCliTurnIdsRef.current.add(meta.turnId); },
            onThinking: (delta) => setRunningSpeakers((prev) => (prev[targetBot.id] ? { ...prev, [targetBot.id]: { ...prev[targetBot.id], thinking: prev[targetBot.id].thinking + delta } } : prev)),
            onToolCall: (ev) => {
              toolCount += 1;
              const label = formatToolCallDisplay({ name: ev.toolName, input: ev.inputPreview }).primary;
              setRunningSpeakers((prev) => (prev[targetBot.id] ? { ...prev, [targetBot.id]: { ...prev[targetBot.id], activeTool: label, toolCount } } : prev));
            },
            onToolResult: () => setRunningSpeakers((prev) => (prev[targetBot.id] ? { ...prev, [targetBot.id]: { ...prev[targetBot.id], activeTool: null } } : prev)),
            onDelta: (delta) => {
              finalOutput += delta;
              setRunningSpeakers((prev) => (prev[targetBot.id] ? { ...prev, [targetBot.id]: { ...prev[targetBot.id], buffer: prev[targetBot.id].buffer + delta } } : prev));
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
          onThinking: (delta) => setRunningSpeakers((prev) => (prev[targetBot.id] ? { ...prev, [targetBot.id]: { ...prev[targetBot.id], thinking: prev[targetBot.id].thinking + delta } } : prev)),
          onDelta: (delta) => {
            finalOutput += delta;
            setRunningSpeakers((prev) => (prev[targetBot.id] ? { ...prev, [targetBot.id]: { ...prev[targetBot.id], buffer: prev[targetBot.id].buffer + delta } } : prev));
          },
        });
        finalOutput = finalOutput || res.content;
        inputTokens = res.inputTokens;
        outputTokens = res.outputTokens;
        engineName = res.engine;
      } else {
        throw new Error(t('bots.groups.noLocalModelErr', { name: targetBot.name }));
      }

      if (finalOutput.trim()) {
        await persistBotMessage(false);
        void collabHubApi.recordGroupTurn(gid, false).then(setGovernance).catch(() => {});
      }
      return finalOutput.trim();
    } catch (err) {
      if (((err as Error)?.name === 'AbortError' || signal.aborted) && finalOutput.trim()) {
        await persistBotMessage(true).catch(() => null);
        return finalOutput.trim();
      }
      throw err;
    } finally {
      if (cliTurnId) activeCliTurnIdsRef.current.delete(cliTurnId);
      setRunningSpeakers((prev) => {
        const copy = { ...prev };
        delete copy[targetBot.id];
        return copy;
      });
    }
  };

  const resolveMentionTargets = (text: string, quote?: GroupQuoteMeta | null): NormalizedBotProfile[] => {
    const activeMembers = memberBots.filter((b) => b.avatar.status === 'active');
    if (/@(all|全体|所有人|全体伙伴)\b/i.test(text) || /@(all|全体|所有人|全体伙伴)(?=\s|$)/i.test(text)) {
      return activeMembers;
    }
    const matched = activeMembers.filter((b) => text.includes(`@${b.name}`));
    if (matched.length > 0) return matched;
    if (quote?.senderType === 'bot') {
      const quotedBot = activeMembers.find((b) => b.id === quote.senderId);
      if (quotedBot) return [quotedBot];
    }
    if (governance?.unmentionedPolicy === 'mentions_only') {
      return [];
    }
    return activeMembers.length > 0 ? [activeMembers[0]] : [];
  };

  const insertMentionInComposer = (name: string) => {
    setDraft((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}@${name} `);
    window.setTimeout(() => composerInputRef.current?.focus(), 20);
  };

  const handleRetryFailedReply = async (item: FailedGroupReply) => {
    if (!selectedGroupId || Object.keys(runningSpeakers).length > 0) return;
    setFailedReplies((prev) => prev.filter((r) => r.id !== item.id));
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await runCompanionReply(selectedGroupId, item.bot, item.prompt, item.history, controller.signal);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setFailedReplies((prev) => [
          ...prev,
          { ...item, error: e instanceof Error ? e.message : String(e), createdAt: Date.now() },
        ]);
      }
    } finally {
      abortRef.current = null;
    }
  };

  const stopActiveGroupTurns = () => {
    for (const tid of activeCliTurnIdsRef.current) void cancelLocalCliTurn(tid);
    activeCliTurnIdsRef.current.clear();
    abortRef.current?.abort();
  };

  const handleSendGroupMessage = async () => {
    if (!selectedGroupId || !draft.trim() || Object.keys(runningSpeakers).length > 0) return;
    if (governance?.pausedForContinue) {
      setError(t('bots.groups.roundLimitErr'));
      return;
    }
    const text = draft.trim();
    const currentQuote = replyQuote;
    setDraft('');
    setReplyQuote(null);
    setError(null);
    setMentionsHint(false);
    const savedUser = await apiRequest<BotGroupMessage>(
      `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({
          senderType: 'user',
          senderId: 'user',
          contentText: text,
          metadataJson: currentQuote ? JSON.stringify({ quote: currentQuote }) : '{}',
        }),
      },
    );
    const nextHistory = [...messages, savedUser];
    setMessages(nextHistory);

    const targets = resolveMentionTargets(text, currentQuote);
    if (targets.length === 0) {
      if (governance?.unmentionedPolicy === 'mentions_only') setMentionsHint(true);
      return;
    }

    void collabHubApi
      .recordGroupTurn(selectedGroupId, true)
      .then(setGovernance)
      .catch(() => {});

    const effectivePrompt = currentQuote
      ? `[Quoted ${currentQuote.senderName}: ${currentQuote.excerpt}]\n${text}`
      : text;

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      if (roundtableMode && targets.length > 0) {
        const activeMembers = memberBots.filter((b) => b.avatar.status === 'active');
        const panel = activeMembers.length >= 2 ? activeMembers : targets;
        const transcriptParts: string[] = [];
        const failures: FailedGroupReply[] = [];
        for (const speaker of panel) {
          if (controller.signal.aborted) break;
          const promptForSpeaker =
            transcriptParts.length > 0
              ? `${effectivePrompt}\n\n[Prior roundtable points]\n${transcriptParts.join('\n\n')}\n\nRespond concisely with your unique perspective.`
              : `${effectivePrompt}\n\n[Roundtable discussion] Share your concise opening view.`;
          try {
            const out = await runCompanionReply(selectedGroupId, speaker, promptForSpeaker, nextHistory, controller.signal);
            if (out) transcriptParts.push(`**${speaker.name}**: ${out.slice(0, 600)}`);
          } catch (err) {
            if ((err as Error).name !== 'AbortError') {
              failures.push({ id: `fail_${Date.now()}_${speaker.id}`, bot: speaker, prompt: promptForSpeaker, history: nextHistory, error: err instanceof Error ? err.message : String(err), createdAt: Date.now(), quote: currentQuote });
            }
          }
        }
        if (!controller.signal.aborted && transcriptParts.length >= 2 && panel[0]) {
          await runCompanionReply(
            selectedGroupId,
            panel[0],
            `Synthesize a concise consensus summary and concrete next steps from this roundtable on "${text}":\n\n${transcriptParts.join('\n\n')}`,
            nextHistory,
            controller.signal,
          ).catch(() => {});
        }
        if (failures.length > 0) setFailedReplies((prev) => [...prev, ...failures]);
        return;
      }

      const settled = await Promise.allSettled(
        targets.map((bot) => runCompanionReply(selectedGroupId, bot, effectivePrompt, nextHistory, controller.signal)),
      );
      const failures: FailedGroupReply[] = [];
      settled.forEach((res, idx) => {
        if (res.status === 'rejected' && (res.reason as Error)?.name !== 'AbortError') {
          failures.push({
            id: `fail_${Date.now()}_${idx}_${targets[idx].id}`,
            bot: targets[idx],
            prompt: effectivePrompt,
            history: nextHistory,
            error: res.reason instanceof Error ? res.reason.message : String(res.reason),
            createdAt: Date.now(),
            quote: currentQuote,
          });
        }
      });
      if (failures.length > 0) {
        setFailedReplies((prev) => [...prev, ...failures]);
      }
    } finally {
      abortRef.current = null;
    }
  };

  const handleSendThreadReply = async (rootMessageId: string, text: string) => {
    if (!selectedGroupId || !text.trim() || Object.keys(runningSpeakers).length > 0) return;
    const savedUser = await apiRequest<BotGroupMessage>(
      `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({
          threadRootId: rootMessageId,
          senderType: 'user',
          senderId: 'user',
          contentText: text.trim(),
          metadataJson: '{}',
        }),
      },
    );
    const rootMsg = messages.find((m) => m.id === rootMessageId);
    const threadHistory = [
      ...(rootMsg ? [rootMsg] : []),
      ...(partitioned.repliesByRootId[rootMessageId] ?? []),
      savedUser,
    ];
    setMessages((prev) => [...prev, savedUser]);
    const targets = resolveMentionTargets(text, null);
    if (targets.length === 0) return;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await Promise.allSettled(
        targets.map((bot) =>
          runCompanionReply(selectedGroupId, bot, text, threadHistory, controller.signal, rootMessageId),
        ),
      );
    } finally {
      abortRef.current = null;
    }
  };

  const handleRunAllPlanSteps = async (planItem: BotGroupPlanWithSteps) => {
    if (!selectedGroupId || runningStepId || runningPlanId) return;
    const pending = planItem.steps.filter((s) => s.status !== 'COMPLETED');
    if (pending.length === 0) return;
    setRunningPlanId(planItem.plan.id);
    const controller = new AbortController();
    abortRef.current = controller;
    let prevContext = '';
    try {
      for (const st of pending) {
        if (controller.signal.aborted) break;
        const bot =
          (st.assigneeBotId ? botMap.get(st.assigneeBotId) : undefined) ??
          memberBots.find((b) => b.avatar.status === 'active') ??
          memberBots[0];
        if (!bot) break;
        setRunningStepId(st.id);
        await apiRequest(
          `/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/plans/${encodeURIComponent(planItem.plan.id)}/steps/${encodeURIComponent(st.id)}`,
          { method: 'PUT', body: JSON.stringify({ status: 'RUNNING' }) },
        ).catch(() => null);
        const stepPrompt = prevContext
          ? `${t('bots.groups.stepPrompt', { worktreeNote: '', description: st.description })}\n\n[Previous step result]\n${prevContext.slice(0, 700)}`
          : t('bots.groups.stepPrompt', { worktreeNote: '', description: st.description });
        try {
          const out = await runCompanionReply(selectedGroupId, bot, stepPrompt, messages, controller.signal);
          await apiRequest(`/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/plans/${encodeURIComponent(planItem.plan.id)}/steps/${encodeURIComponent(st.id)}`, { method: 'PUT', body: JSON.stringify({ status: 'COMPLETED' }) });
          prevContext = out;
        } catch (err) {
          if ((err as Error).name !== 'AbortError') {
            setError(err instanceof Error ? err.message : String(err));
            await apiRequest(`/api/v1/bot-groups/${encodeURIComponent(selectedGroupId)}/plans/${encodeURIComponent(planItem.plan.id)}/steps/${encodeURIComponent(st.id)}`, { method: 'PUT', body: JSON.stringify({ status: 'FAILED' }) }).catch(() => null);
          }
          break;
        }
        await loadGroupDetail(selectedGroupId);
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setRunningStepId(null);
      setRunningPlanId(null);
      abortRef.current = null;
      await loadGroupDetail(selectedGroupId);
    }
  };

  const handleExportMinutes = () => {
    if (!currentGroup) return;
    const md = formatGroupMinutesMarkdown({
      group: currentGroup,
      members,
      botMap,
      rootMessages: partitioned.rootMessages,
      repliesByRootId: partitioned.repliesByRootId,
      plans,
      userLabel: t('companionUx.group.selfLabel'),
    });
    void copyTextToClipboard(md);
    downloadBlobFile(
      new Blob([md], { type: 'text/markdown;charset=utf-8' }),
      slugifyGroupFilename(currentGroup.name),
    );
    setExportedMinutes(true);
    window.setTimeout(() => setExportedMinutes(false), 1800);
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
      const stepPrompt = t('bots.groups.stepPrompt', { worktreeNote, description });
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
          {t('bots.groups.headerDesc')}
        </p>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('bots.groups.newGroup')}</span>
        </button>
      </div>

      {groups.length === 0 ? (
        <UiEmptyState
          icon={<Users className="h-6 w-6" />}
          title={t('bots.groups.emptyTitle')}
          description={t('bots.groups.emptyDesc')}
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('bots.groups.createGroup')}</span>
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[204px_minmax(0,1fr)] xl:grid-cols-[204px_minmax(0,1fr)_264px] 2xl:grid-cols-[220px_minmax(0,1fr)_290px]">
          {/* Left: Groups & Members */}
          <div className="min-w-0 space-y-4 rounded-2xl border p-3" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}>
            <div className="space-y-1">
              <div className="px-1 text-[11px] font-semibold uppercase" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('bots.groups.listHeader')}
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
                      markGroupRead(g.id);
                      window.dispatchEvent(new Event('mateone:bots-updated'));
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
                {t('bots.groups.membersCount', { count: memberBots.length })}
              </div>
              <div className="space-y-1">
                {memberBots.map((mb) => {
                  const memberIssue = detectCompanionModelIssue(mb, healthEnv);
                  return (
                    <div key={mb.id} className="flex items-center justify-between gap-1 rounded-lg px-1.5 py-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setDraft((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}@${mb.name} `)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                        title={t('bots.groups.mentionTitle')}
                      >
                        <span
                          className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                        >
                          <CompanionAvatar emoji={mb.avatar.emoji} color={mb.avatar.color} name={mb.name} />
                          {memberIssue && (
                            <span
                              className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border bg-amber-400"
                              style={{ borderColor: 'var(--mo-composer-bg)' }}
                            />
                          )}
                        </span>
                        <span className="truncate font-medium">{mb.name}</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`group-member-edit-btn-${mb.id}`}
                        onClick={() => setEditingMember(mb)}
                        title={t('companionUx3.groupEdit.btnTooltip')}
                        className="cursor-pointer rounded p-0.5 opacity-60 hover:opacity-100"
                      >
                        <Settings2 className="h-3 w-3" />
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
                    title={t('bots.groups.addMemberTitle')}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Center: Group Chat Timeline & Composer */}
          <div
            className="flex h-[560px] min-w-0 flex-col overflow-hidden rounded-2xl border"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold">{currentGroup?.name}</div>
                {currentGroup?.description && (
                  <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {currentGroup.description}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {selectedGroupId && (
                  <button
                    type="button"
                    data-testid="group-notify-mode-btn"
                    onClick={() => setNotifyMode(cycleGroupNotificationMode(selectedGroupId))}
                    title={t('companionUx2.notify.cycleTooltip', {
                      mode: t(`companionUx2.notify.${notifyMode}`),
                    })}
                    className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {notifyMode === 'all' ? (
                      <Bell className="h-3 w-3" />
                    ) : notifyMode === 'mentions' ? (
                      <AtSign className="h-3 w-3 text-blue-500" />
                    ) : (
                      <BellOff className="h-3 w-3 opacity-70" />
                    )}
                    <span>{t(`companionUx2.notify.${notifyMode}`)}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDraft((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}@all `)}
                  className="mo-hover shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  @all
                </button>
                <button
                  type="button"
                  data-testid="group-export-minutes-btn"
                  onClick={handleExportMinutes}
                  title={t('groupComposer.exportMinutesTitle')}
                  className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  {exportedMinutes ? <Check className="h-3 w-3 text-emerald-500" /> : <Download className="h-3 w-3" />}
                  <span>{exportedMinutes ? t('chat.copied') : t('groupComposer.exportMinutes')}</span>
                </button>
              </div>
            </div>

            {/* Compact search & filter strip */}
            {messages.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-1.5 border-b px-4 py-1.5 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
              >
                <div className="relative min-w-[140px] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 opacity-50" />
                  <input
                    type="text"
                    data-testid="group-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t('groupComposer.searchPlaceholder')}
                    className="h-6 w-full rounded-full border bg-transparent pr-2 pl-6 text-[11px] outline-none"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  />
                </div>
                <button
                  type="button"
                  aria-label={t('groupComposer.filterSender')}
                  title={t('groupComposer.filterSender')}
                  onClick={() =>
                    setSenderFilter((cur) => {
                      const opts = ['all', 'user', ...memberBots.map((b) => b.id)];
                      return opts[(opts.indexOf(cur) + 1) % opts.length];
                    })
                  }
                  className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-full border px-2 text-[10px]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  {senderFilter === 'all'
                    ? t('groupComposer.allSenders')
                    : senderFilter === 'user'
                      ? t('companionUx.group.selfLabel')
                      : (botMap.get(senderFilter)?.name ?? senderFilter)}
                </button>
                <button
                  type="button"
                  data-testid="group-filter-threaded"
                  onClick={() => setThreadedOnly((v) => !v)}
                  className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px]"
                  style={{
                    backgroundColor: threadedOnly ? 'var(--mo-send-bg)' : 'transparent',
                    borderColor: threadedOnly ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                    color: threadedOnly ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                  }}
                >
                  <MessageSquare className="h-2.5 w-2.5" />
                  <span>{t('groupThread.filterOnly')}</span>
                </button>
              </div>
            )}

            {selectedGroupId && (
              <BotGroupGovernanceBar
                groupId={selectedGroupId}
                governance={governance ?? defaultGroupGovernance(selectedGroupId)}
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

            {mentionsHint && (
              <div data-testid="group-mentions-only-hint" className="mx-4 mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-[11px]" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)', color: 'var(--mo-fg-secondary)' }}>
                <span>{t('bots.groups.mentionsOnlyNotice')}</span>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" onClick={() => { setDraft((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}@all `); setMentionsHint(false); window.setTimeout(() => composerInputRef.current?.focus(), 20); }} className="mo-hover cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-medium" style={{ borderColor: 'var(--mo-border-default)' }}>@all</button>
                  <button type="button" onClick={() => setMentionsHint(false)} className="cursor-pointer opacity-60 hover:opacity-100" aria-label={t('common.cancel')}><X className="h-3 w-3" /></button>
                </div>
              </div>
            )}

            {error && (
              <div className="mx-4 mt-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[11px] text-red-500">
                {error}
              </div>
            )}

            <div data-testid="group-messages-scroll" className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-4 pt-3">
              {filteredRoots.length === 0 && activeSpeakersList.length === 0 && (
                <div className="py-12 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  {messages.length > 0 ? t('groupComposer.noMatches') : t('bots.groups.emptyChat')}
                </div>
              )}
              {filteredRoots.map((m) => {
                const summary = partitioned.threadSummariesByRootId[m.id] ?? null;
                const responders = summary
                  ? summary.responderIds.map((rid) => {
                      const b = botMap.get(rid);
                      return {
                        id: rid,
                        name: b?.name ?? t('companionUx.group.selfLabel'),
                        emoji: b?.avatar.emoji ?? null,
                        color: b?.avatar.color ?? 'slate',
                      };
                    })
                  : [];
                return (
                  <BotGroupMessageItem
                    key={m.id}
                    groupId={selectedGroupId ?? 'default'}
                    message={m}
                    botInfo={m.senderType === 'bot' ? (botMap.get(m.senderId) ?? null) : null}
                    memberNames={memberBots.map((mb) => mb.name)}
                    actorLabel={t('companionUx.group.selfLabel')}
                    threadSummary={summary}
                    threadResponders={responders}
                    onOpenThread={(msg) => setActiveThreadRootId(msg.id)}
                    onMentionMember={insertMentionInComposer}
                    onQuoteMessage={(q) => {
                      setReplyQuote(q);
                      if (q.senderType === 'bot' && q.senderName) {
                        insertMentionInComposer(q.senderName);
                      }
                    }}
                    onInspectTrace={(msg, bot) => setTraceTarget({ msg, bot })}
                  />
                );
              })}

              {failedReplies.map((fail) => (
                <div
                  key={fail.id}
                  data-testid="group-failed-reply-card"
                  className="flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-500/5 px-3 py-2 text-xs"
                >
                  <div className="h-7 w-7 shrink-0">
                    <CompanionAvatar emoji={fail.bot.avatar.emoji} color={fail.bot.avatar.color} name={fail.bot.name} />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-red-600 dark:text-red-400">
                        {t('companionUx.group.failedTitle', { name: fail.bot.name })}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="group-failed-retry-btn"
                          onClick={() => void handleRetryFailedReply(fail)}
                          className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-0.5 text-[10px] font-medium text-red-600 dark:text-red-300"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>{t('companionUx.group.retryBtn')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setFailedReplies((prev) => prev.filter((r) => r.id !== fail.id))}
                          className="cursor-pointer opacity-60 hover:opacity-100"
                          aria-label={t('common.cancel')}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <details className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      <summary className="cursor-pointer">{t('companionUx.group.failedDetail')}</summary>
                      <pre className="mt-1 whitespace-pre-wrap font-mono text-[10px] text-red-500">{fail.error}</pre>
                    </details>
                    <CompanionModelRecoveryBanner
                      bot={fail.bot.raw}
                      issue={detectCompanionModelIssue(fail.bot, healthEnv)}
                      runtimeError={fail.error}
                      compact
                      onFixed={() => {
                        setFailedReplies((prev) => prev.filter((r) => r.id !== fail.id));
                        onBotsMutated?.();
                      }}
                      onOpenSettings={() => setEditingMember(fail.bot)}
                    />
                  </div>
                </div>
              ))}

              {activeSpeakersList.map((sp) => (
                <BotGroupLiveSpeakerCard key={sp.botId} speaker={sp} />
              ))}
              <div ref={messagesEndRef} />
            </div>

            <BotGroupComposer
              draft={draft}
              setDraft={setDraft}
              textareaRef={composerInputRef}
              memberBots={memberBots}
              replyQuote={replyQuote}
              onClearQuote={() => setReplyQuote(null)}
              isBusy={activeSpeakersList.length > 0}
              roundtableMode={roundtableMode}
              onToggleRoundtable={() => setRoundtableMode((v) => !v)}
              onInsertMention={insertMentionInComposer}
              onSend={() => void handleSendGroupMessage()}
              onStop={stopActiveGroupTurns}
            />
          </div>

          {/* Right: Group Collaborative Plans */}
          <div
            className="min-w-0 space-y-3 rounded-2xl border p-3 lg:col-span-2 xl:col-span-1"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-composer-bg)' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <ClipboardList className="h-3.5 w-3.5" />
                <span>{t('bots.groups.actionPlans')}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPlanForm((v) => !v)}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <Plus className="h-3 w-3" />
                <span>{t('bots.groups.newPlan')}</span>
              </button>
            </div>

            {showPlanForm && (
              <div className="space-y-2 rounded-xl border p-2.5 text-xs" style={{ borderColor: 'var(--mo-border-default)' }}>
                <UiInput
                  value={planTitle}
                  onChange={(e) => setPlanTitle(e.target.value)}
                  placeholder={t('bots.groups.planTitlePlaceholder')}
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
                      placeholder={t('bots.groups.stepDescPlaceholder', { num: idx + 1 })}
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
                    + {t('bots.groups.addStep')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCreatePlan()}
                    className="cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                  >
                    {t('bots.groups.createPlan')}
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2.5 overflow-y-auto">
              {plans.length === 0 ? (
                <p className="py-6 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('bots.groups.noPlans')}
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
                      <div className="flex shrink-0 items-center gap-1">
                        {steps.some((s) => s.status !== 'COMPLETED') && (
                          <button
                            type="button"
                            data-testid={`group-run-all-plan-${plan.id}`}
                            disabled={Boolean(runningStepId) && runningPlanId !== plan.id}
                            onClick={() => {
                              if (runningPlanId === plan.id) abortRef.current?.abort();
                              else void handleRunAllPlanSteps({ plan, steps });
                            }}
                            className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px] font-medium disabled:opacity-40"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                          >
                            {runningPlanId === plan.id ? (
                              <Square className="h-2.5 w-2.5" />
                            ) : (
                              <ListChecks className="h-2.5 w-2.5" />
                            )}
                            <span>
                              {runningPlanId === plan.id
                                ? t('common.stop')
                                : t('groupComposer.runAllSteps')}
                            </span>
                          </button>
                        )}
                        <span
                          className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                        >
                          {plan.status}
                        </span>
                      </div>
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
                                <span>{assignee?.name ?? t('bots.groups.autoAssign')}</span>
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
                              title={t('bots.groups.runStepTitle')}
                            >
                              {isDone ? (
                                <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Play className="h-2.5 w-2.5" />
                              )}
                              <span>
                                {isRunning ? '...' : isDone ? t('bots.groups.rerun') : t('bots.groups.run')}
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
        existingGroupNames={groups.map((g) => g.name)}
        onClose={() => setCreateOpen(false)}
        onCreated={async (grp) => {
          window.dispatchEvent(new Event('mateone:bots-updated'));
          await loadGroups();
          setSelectedGroupId(grp.id);
        }}
      />

      <BotGroupExecutionDrawer
        open={Boolean(traceTarget)}
        message={traceTarget?.msg ?? null}
        botInfo={traceTarget?.bot ?? null}
        onClose={() => setTraceTarget(null)}
      />

      <GroupMemberQuickEditModal
        bot={editingMember}
        cliHarnesses={cliHarnesses}
        onClose={() => setEditingMember(null)}
        onSaved={() => onBotsMutated?.()}
      />

      <BotGroupThreadDrawer
        open={Boolean(activeThreadRoot)}
        rootMessage={activeThreadRoot}
        replies={activeThreadReplies}
        memberBots={memberBots}
        botMap={botMap}
        actorLabel={t('companionUx.group.selfLabel')}
        liveSpeakers={activeThreadRootId ? activeSpeakersList : []}
        onClose={() => setActiveThreadRootId(null)}
        onSendReply={handleSendThreadReply}
        onStop={() => abortRef.current?.abort()}
      />
    </div>
  );
}
