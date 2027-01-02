import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Bookmark, Check, ChevronDown, ChevronRight, Eraser, FileCode2, FileText, Loader2, Minimize2, Pencil, RefreshCw, RotateCcw, Shuffle, X } from 'lucide-react';
import { copyTextToClipboard } from '../../lib/clipboard';
import { useTheme } from '../../theme';
import { useI18n, type I18nParams } from '../../i18n';
import { RichAnswerCard, ThinkingBlockCard } from '../../components/RichAnswerCard';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import { UiSelect, type UiSelectOption } from '../../components/ui';
import type { TurnChangeSetItem } from '../../lib/engineeringApi';
import type { LocalCliStatusEvent } from '../../lib/localRuntime';
import type { AttachedContextChip, BotSummary } from './composerPalette';
import { MessageActionBar } from './MessageActionBar';
import { MessageNavRail } from './MessageNavRail';
import { useMessageReadAloud } from './useMessageReadAloud';
import {
  MESSAGE_BOOKMARKS_UPDATED_EVENT,
  listMessageBookmarks,
  removeMessageBookmark,
  toggleMessageBookmark,
} from './messageBookmarkStore';
import {
  CONTEXT_COMPACTING_EVENT,
  CONTEXT_COMPACTION_UPDATED_EVENT,
  TRIGGER_CONTEXT_COMPACT_EVENT,
  buildCompactedContextDigest,
  clearSessionCompaction,
  computeCompactionSavings,
  estimateSessionContextUsage,
  getSessionCompaction,
  saveSessionCompaction,
} from './contextCompaction';
import { publishContextUsageSnapshot } from './ComposerContextRing';
import { SelectionQuotePopover } from './SelectionQuotePopover';
import { formatCompactTokens, resolveContextLimit } from './sessionTelemetry';
import { syncSessionActivitySnapshot } from './usageActivityStore';
import { TurnChangeSetCard } from './TurnChangeSetCard';
import { DeliverableArtifactCard } from './DeliverableArtifactCard';
import { recordSessionOutcomeSnippet } from './deliverableArtifacts';
import { PersistedToolCallsFold } from './PersistedToolCallsFold';
import { CompanionDmThreadsBar } from './CompanionDmThreadsBar';
import { CompanionLearningFooter } from './CompanionLearningFooter';
import { NextStepSuggestionsBar } from './NextStepSuggestionsBar';
import {
  CONTEXT_RESET_UPDATED_EVENT,
  clearSessionContextReset,
  getSessionContextReset,
  handleContextResetCommand,
} from '../bots/companionUxStore';
import { findCompanionForSession } from '../bots/companionHistory';
import { WorkspaceArenaCard } from './WorkspaceArenaCard';
import { AskUserQuestionCard } from './AskUserQuestionCard';
import { extractLatestClarificationCard } from './askUserQuestionParser';
import { ChatFindInPageBar } from './ChatFindInPageBar';
import { CollapsibleUserMessage } from './CollapsibleUserMessage';
import { InlineUserMessageEditor } from './InlineUserMessageEditor';
import { InterruptedTurnBanner } from './InterruptedTurnBanner';
import {
  clearSessionInterrupted,
} from './useStreamBuffer';
import { getCompactionStormTracker } from './compactionStormGuard';
import {
  GOAL_MILESTONES_UPDATED_EVENT,
  dismissGoalMilestone,
  listGoalMilestones,
  type GoalMilestoneKind,
} from './goalMilestoneStore';
import { getImeGuardState, isImeKeyEvent } from './imeGuard';
import {
  DEFAULT_MESSAGE_WINDOW_SIZE,
  MESSAGE_WINDOW_LOAD_STEP,
  computeMessageWindow,
  computeNextLoadBatch,
  expandWindowForMessageIndex,
} from './messageStreamWindow';
import { UserMessageImageStrip } from './UserMessageImageStrip';
import { PinnedPlanTodoBar } from './PinnedPlanTodoBar';
import { deriveLatestSessionPlan } from './planTodoProjection';
import {
  copyPngBlobToClipboard,
  downloadBlobFile,
  extractShareableAttachmentNames,
  extractShareableMessageText,
  formatMessagesAsMarkdown,
  formatUserMessageForCopy,
  renderMessagesToSharePng,
  type ShareableMessage,
} from './messageShareExport';
import { ShareSelectionBar } from './ShareSelectionBar';
import { JumpToBottomPill, PrevUserMessageJumpChip } from './StreamNavigationChips';
import { ImageLightboxModal, type LightboxImageItem } from './ImageLightboxModal';
import { PastedTextPreviewModal } from './PastedTextPreviewModal';
import { WorkspaceInlineSetupCard } from './WorkspaceInlineSetupCard';
import { AssistantAvatar, UserQuoteCard } from './WorkspaceMessageComponents';
import {
  findLastCompanionName,
  parsePersistedToolCalls,
  parseUsageBadge,
  parseUserDisplayParts,
  resolveCompanionForTurn,
  stripThinkingTags,
  type ArenaState,
  type InlineSetupCardItem,
  type SessionMessage,
} from './workspaceTypes';

export interface WorkspaceMessageStreamProps<TTool extends { status: string; name: string; preview?: string }> {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  bottomRef: RefObject<HTMLDivElement | null>;
  userPinnedBottomRef: RefObject<boolean>;
  showScrollBottom: boolean;
  setShowScrollBottom: (v: boolean) => void;
  persistedMessages: SessionMessage[];
  arenaState: ArenaState<TTool> | null;
  inlineSquadNode?: ReactNode;
  inlineSetupCards: InlineSetupCardItem[];
  optimisticUserText: string | null;
  streaming: boolean;
  streamingCompanionName: string | null;
  attachedChips: AttachedContextChip[];
  selectedCompanion: SidebarBotSummary | null;
  bots: BotSummary[];
  cliTools: TTool[];
  liveToolTimelineNode: ReactNode;
  renderArenaToolTimeline: (tools: TTool[]) => ReactNode;
  cliThinking: string;
  streamBuffer: string;
  streamStatus?: LocalCliStatusEvent | null;
  streamElapsedSec: number;
  livePermissionNode?: ReactNode;
  liveUsage?: { inputTokens: number; outputTokens: number };
  turnChangeSets?: TurnChangeSetItem[];
  onRevertChangeSet?: (turnId: string, path?: string) => Promise<void>;
  onReapplyChangeSet?: (turnId: string, path?: string) => Promise<void>;
  onInspectChangeSetDiff?: (changeSet?: TurnChangeSetItem) => void;
  chatError: string | null;
  errorBannerNode: ReactNode;
  composerNode: ReactNode;
  isZh?: boolean;
  t?: (key: string, params?: I18nParams) => string;
  selectedId: string | null;
  modelSelection?: string;
  modelSourceOptions: UiSelectOption[];
  detectedCliModels?: Record<string, string>;
  onSetModelSelection: (val: string) => void;
  onRetryUnanswered?: (prompt: string, nextSelection?: string) => void;
  onClearError: () => void;
  onInspectAttachment: (
    kind: string,
    label: string,
    meta?: { path?: string; content?: string },
  ) => void;
  onQuote: (text: string) => void;
  onEditMessage: (text: string) => void;
  onCommitInlineEdit?: (msg: SessionMessage, nextText: string) => Promise<void>;
  onContinueInterrupted?: () => void;
  onQuickSendPrompt?: (prompt: string) => void | Promise<void | boolean>;
  onRegenerateMessage: (assistantMsg: SessionMessage, prevUser: SessionMessage) => void;
  onShareSession: () => Promise<void>;
  onNavigateSection?: (section: 'models' | 'settings') => void;
  onRetryArenaSlots: (sides: Array<'left' | 'right'>) => void;
  onDismissArena: () => void;
  onAdoptArenaWinner: (side: 'left' | 'right') => void;
  onStartDebate?: (judgeSel?: string) => void;
  onAdoptConsensus?: () => void;
  judgeSelection?: string;
  onDismissSetupCard: (cardId: string) => void;
  onEditSetupField: (cardId: string, fieldKey: string, val: string) => void;
  onExecuteSetupCard: (cardId: string) => void;
  onStartCompanionChat?: (bot: SidebarBotSummary) => void;
  onOpenSession?: (sessionId: string) => void;
  onSessionsMutated?: () => void;
  onForkFromMessage?: (msg: SessionMessage) => void;
  onRewindToMessage?: (msg: SessionMessage) => void;
  onStartThreadFromMessage?: (msg: SessionMessage) => void;
}

export function WorkspaceMessageStream<TTool extends { status: string; name: string; preview?: string }>(
  props: WorkspaceMessageStreamProps<TTool>,
) {
  const {
    scrollContainerRef,
    bottomRef,
    userPinnedBottomRef,
    showScrollBottom,
    setShowScrollBottom,
    persistedMessages,
    arenaState,
    inlineSquadNode,
    inlineSetupCards,
    optimisticUserText,
    streaming,
    streamingCompanionName,
    attachedChips,
    selectedCompanion,
    bots,
    cliTools,
    liveToolTimelineNode,
    renderArenaToolTimeline,
    cliThinking,
    streamBuffer,
    streamStatus,
    streamElapsedSec,
    livePermissionNode,
    liveUsage,
    turnChangeSets = [],
    onRevertChangeSet,
    onReapplyChangeSet,
    onInspectChangeSetDiff,
    chatError,
    errorBannerNode,
    composerNode,
    selectedId,
    modelSelection,
    modelSourceOptions,
    detectedCliModels,
    onSetModelSelection,
    onRetryUnanswered,
    onClearError,
    onInspectAttachment,
    onQuote,
    onEditMessage,
    onCommitInlineEdit,
    onContinueInterrupted,
    onQuickSendPrompt,
    onRegenerateMessage,
    onShareSession,
    onNavigateSection,
    onRetryArenaSlots,
    onDismissArena,
    onAdoptArenaWinner,
    onStartDebate,
    onAdoptConsensus,
    judgeSelection,
    onDismissSetupCard,
    onEditSetupField,
    onExecuteSetupCard,
    onStartCompanionChat,
    onOpenSession,
    onSessionsMutated,
    onForkFromMessage,
    onRewindToMessage,
    onStartThreadFromMessage,
  } = props;

  const activeDmCompanion = useMemo<SidebarBotSummary | null>(
    () => selectedCompanion ?? (findCompanionForSession(selectedId, bots) as SidebarBotSummary | null),
    [selectedCompanion, selectedId, bots],
  );

  const { t, locale } = useI18n();
  const { resolvedAppearance } = useTheme();
  const readAloud = useMessageReadAloud(locale);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedShareIds, setSelectedShareIds] = useState<string[]>([]);
  const [dismissedAskMsgId, setDismissedAskMsgId] = useState<string | null>(null);
  const [resetTick, setResetTick] = useState(0);
  const [bookmarkTick, setBookmarkTick] = useState(0);
  const [compactionTick, setCompactionTick] = useState(0);
  const [milestoneTick, setMilestoneTick] = useState(0);
  const [compacting, setCompacting] = useState(false);
  const compactingRef = useRef(false);
  const compactTimerRef = useRef<number | null>(null);
  const [compactionExpanded, setCompactionExpanded] = useState(false);
  const [bookmarksExpanded, setBookmarksExpanded] = useState(true);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  const sessionPlan = useMemo(
    () => deriveLatestSessionPlan({ persistedMessages, liveTools: cliTools, streamBuffer }),
    [persistedMessages, cliTools, streamBuffer],
  );
  const clarificationCard = useMemo(
    () => (!streaming ? extractLatestClarificationCard(persistedMessages) : null),
    [persistedMessages, streaming],
  );
  const [previewGallery, setPreviewGallery] = useState<{
    images: LightboxImageItem[];
    initialIndex: number;
  } | null>(null);
  const [previewPastedText, setPreviewPastedText] = useState<{
    title: string;
    content: string;
    lineCount?: number;
  } | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [inlineEditBusy, setInlineEditBusy] = useState(false);
  const [hasNewWhileScrolledUp, setHasNewWhileScrolledUp] = useState(false);
  const [prevUserAbove, setPrevUserAbove] = useState<{ id: string; snippet: string } | null>(null);
  const [visibleMsgCount, setVisibleMsgCount] = useState(DEFAULT_MESSAGE_WINDOW_SIZE);
  const [pendingJumpMsgId, setPendingJumpMsgId] = useState<string | null>(null);
  const prevScrollAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const prevMsgCountRef = useRef<number>(persistedMessages.length);
  const jumpSuppressUntilRef = useRef(0);

  useEffect(() => {
    if (!selectedId || persistedMessages.length === 0) return;
    let turns = 0;
    let tokens = 0;
    let costUsd = 0;
    for (const pm of persistedMessages) {
      if (pm.role === 'user') turns += 1;
      const badge = parseUsageBadge(pm.usageJson);
      if (badge) {
        tokens += (badge.inputTokens ?? 0) + (badge.outputTokens ?? 0);
        costUsd += (badge.costUsdMicros ?? 0) / 1_000_000;
      }
    }
    syncSessionActivitySnapshot(selectedId, { turns, tokens, costUsd });
    if (!streaming) {
      for (let i = persistedMessages.length - 1; i >= 0; i -= 1) {
        const pm = persistedMessages[i];
        if (pm.role === 'assistant' && pm.contentText?.trim()) {
          recordSessionOutcomeSnippet(selectedId, pm.contentText, locale.startsWith('zh'));
          break;
        }
      }
    }
  }, [selectedId, persistedMessages, streaming, locale, t]);

  useEffect(() => {
    setSelectMode(false);
    setSelectedShareIds([]);
    setDismissedAskMsgId(null);
    setVisibleMsgCount(DEFAULT_MESSAGE_WINDOW_SIZE);
    setPendingJumpMsgId(null);
    prevScrollAnchorRef.current = null;
    prevMsgCountRef.current = persistedMessages.length;
  }, [selectedId]);

  useEffect(() => {
    const prevCount = prevMsgCountRef.current;
    const nextCount = persistedMessages.length;
    prevMsgCountRef.current = nextCount;
    if (nextCount > prevCount) {
      const delta = nextCount - prevCount;
      setVisibleMsgCount((cur) => (cur > DEFAULT_MESSAGE_WINDOW_SIZE ? cur + delta : cur));
    }
  }, [persistedMessages.length]);

  const msgWindow = useMemo(
    () => computeMessageWindow(persistedMessages.length, visibleMsgCount),
    [persistedMessages.length, visibleMsgCount],
  );
  const visibleMessages = useMemo(
    () => persistedMessages.slice(msgWindow.startIndex),
    [persistedMessages, msgWindow.startIndex],
  );

  const loadOlderMessages = (loadAll = false) => {
    const el = scrollContainerRef.current;
    if (el) {
      prevScrollAnchorRef.current = {
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
      };
    }
    setVisibleMsgCount((cur) =>
      loadAll ? Math.max(cur, persistedMessages.length) : cur + MESSAGE_WINDOW_LOAD_STEP,
    );
  };

  useLayoutEffect(() => {
    const anchor = prevScrollAnchorRef.current;
    const el = scrollContainerRef.current;
    if (!anchor || !el) return;
    const delta = el.scrollHeight - anchor.scrollHeight;
    if (delta > 0) {
      el.scrollTop = anchor.scrollTop + delta;
    }
    prevScrollAnchorRef.current = null;
  }, [msgWindow.startIndex, scrollContainerRef]);

  useEffect(() => {
    const onToggle = () => {
      setSelectMode((v) => {
        if (v) setSelectedShareIds([]);
        return !v;
      });
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        selectMode &&
        !isImeKeyEvent(e, getImeGuardState()) &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault();
        setSelectMode(false);
        setSelectedShareIds([]);
      }
    };
    window.addEventListener('mateone:toggle-share-select', onToggle);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mateone:toggle-share-select', onToggle);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selectMode]);

  const toggleShareId = (id: string) => {
    setSelectedShareIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const buildSelectedShareMessages = (): ShareableMessage[] =>
    persistedMessages
      .filter((pm) => selectedShareIds.includes(pm.id))
      .map((pm) => {
        const role: 'user' | 'assistant' = pm.role === 'user' ? 'user' : 'assistant';
        const raw = pm.contentText ?? '';
        return {
          id: pm.id,
          role,
          text: extractShareableMessageText(role, raw),
          attachmentNames: extractShareableAttachmentNames(role, raw),
          createdAt: pm.createdAt,
        };
      });

  useEffect(() => {
    if (!showScrollBottom) {
      setHasNewWhileScrolledUp(false);
    }
  }, [showScrollBottom]);

  useEffect(() => {
    if (showScrollBottom && (streaming || streamBuffer.length > 0)) {
      setHasNewWhileScrolledUp(true);
    }
  }, [streamBuffer.length, persistedMessages.length, streaming, showScrollBottom]);
  useEffect(() => {
    const bump = () => setResetTick((n) => n + 1);
    const bumpBookmarks = () => setBookmarkTick((n) => n + 1);
    const bumpCompaction = () => setCompactionTick((n) => n + 1);
    const bumpMilestones = () => setMilestoneTick((n) => n + 1);
    const onClearEvent = () => {
      if (selectedId && persistedMessages.length > 0) {
        handleContextResetCommand(selectedId, persistedMessages);
      }
    };
    const onCompactEvent = (ev: Event) => {
      if (!selectedId || persistedMessages.length === 0 || compactingRef.current) return;
      const focusInstruction = (ev as CustomEvent<{ focusInstruction?: string }>).detail
        ?.focusInstruction;
      const targetSid = selectedId;
      const messagesSnapshot = persistedMessages;
      const modelHint = modelSelection;
      compactingRef.current = true;
      setCompacting(true);
      window.dispatchEvent(
        new CustomEvent(CONTEXT_COMPACTING_EVENT, { detail: { compacting: true } }),
      );
      if (compactTimerRef.current !== null) {
        window.clearTimeout(compactTimerRef.current);
      }
      compactTimerRef.current = window.setTimeout(() => {
        compactTimerRef.current = null;
        try {
          const lastModelHint = [...messagesSnapshot]
            .reverse()
            .find((m) => m.role === 'assistant' && m.senderName)?.senderName;
          const limit = resolveContextLimit(modelHint ?? lastModelHint);
          const usage = estimateSessionContextUsage(messagesSnapshot, limit);
          const lastId = messagesSnapshot[messagesSnapshot.length - 1]?.id ?? null;
          const digest = buildCompactedContextDigest(messagesSnapshot, focusInstruction, t);
          const savings = computeCompactionSavings(usage.estimatedTokens, digest);
          const stormTracker = getCompactionStormTracker(targetSid);
          stormTracker.onCompactionStarted(usage.estimatedTokens);
          const stormVerdict = stormTracker.onCompactionFinished(savings.estimatedTokensAfter);
          if (stormVerdict.isStorm) {
            window.dispatchEvent(
              new CustomEvent('mateone:compaction-storm', {
                detail: { sessionId: targetSid, consecutiveStalled: stormVerdict.consecutiveStalled },
              }),
            );
          }
          saveSessionCompaction(targetSid, {
            sessionId: targetSid,
            afterMessageId: lastId,
            messageCount: messagesSnapshot.length,
            estimatedTokensBefore: usage.estimatedTokens,
            estimatedTokensAfter: savings.estimatedTokensAfter,
            focusInstruction: focusInstruction?.trim() || null,
            digest,
            compactedAtMs: Date.now(),
          });
          setCompactionExpanded(true);
        } finally {
          compactingRef.current = false;
          setCompacting(false);
          window.dispatchEvent(
            new CustomEvent(CONTEXT_COMPACTING_EVENT, { detail: { compacting: false } }),
          );
        }
      }, 160);
    };
    window.addEventListener(CONTEXT_RESET_UPDATED_EVENT, bump);
    window.addEventListener(MESSAGE_BOOKMARKS_UPDATED_EVENT, bumpBookmarks);
    window.addEventListener(CONTEXT_COMPACTION_UPDATED_EVENT, bumpCompaction);
    window.addEventListener(GOAL_MILESTONES_UPDATED_EVENT, bumpMilestones);
    window.addEventListener('mateone:trigger-context-clear', onClearEvent);
    window.addEventListener(TRIGGER_CONTEXT_COMPACT_EVENT, onCompactEvent);
    const onQuickSend = (ev: Event) => {
      const text = (ev as CustomEvent<{ text?: string }>).detail?.text?.trim();
      if (!text || streaming) return;
      if (onQuickSendPrompt) onQuickSendPrompt(text);
      else onEditMessage(text);
    };
    window.addEventListener('mateone:chat-quick-send', onQuickSend);
    window.addEventListener('storage', bump);
    return () => {
      window.removeEventListener(CONTEXT_RESET_UPDATED_EVENT, bump);
      window.removeEventListener(MESSAGE_BOOKMARKS_UPDATED_EVENT, bumpBookmarks);
      window.removeEventListener(CONTEXT_COMPACTION_UPDATED_EVENT, bumpCompaction);
      window.removeEventListener(GOAL_MILESTONES_UPDATED_EVENT, bumpMilestones);
      window.removeEventListener('mateone:trigger-context-clear', onClearEvent);
      window.removeEventListener(TRIGGER_CONTEXT_COMPACT_EVENT, onCompactEvent);
      window.removeEventListener('mateone:chat-quick-send', onQuickSend);
      window.removeEventListener('storage', bump);
    };
  }, [selectedId, persistedMessages, streaming, modelSelection, onQuickSendPrompt, onEditMessage, t]);

  useEffect(() => {
    return () => {
      if (compactTimerRef.current !== null) {
        window.clearTimeout(compactTimerRef.current);
        compactTimerRef.current = null;
      }
      if (compactingRef.current) {
        compactingRef.current = false;
        setCompacting(false);
        window.dispatchEvent(
          new CustomEvent(CONTEXT_COMPACTING_EVENT, { detail: { compacting: false } }),
        );
      }
    };
  }, [selectedId]);

  useEffect(() => {
    const lastModelHint = [...persistedMessages]
      .reverse()
      .find((m) => m.role === 'assistant' && m.senderName)?.senderName;
    const limit = resolveContextLimit(lastModelHint);
    publishContextUsageSnapshot(estimateSessionContextUsage(persistedMessages, limit));
    return () => {
      publishContextUsageSnapshot(estimateSessionContextUsage([]));
    };
  }, [persistedMessages, selectedId]);

  const scrollAndHighlightMessage = (messageId: string) => {
    const el = scrollContainerRef.current?.querySelector<HTMLElement>(
      `[data-msg-id="${messageId.replace(/"/g, '\\"')}"]`,
    );
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === messageId ? null : cur));
    }, 1800);
  };

  const jumpToMessage = (messageId: string) => {
    const targetIdx = persistedMessages.findIndex((pm) => pm.id === messageId);
    if (targetIdx >= 0 && targetIdx < msgWindow.startIndex) {
      setVisibleMsgCount((cur) =>
        expandWindowForMessageIndex(persistedMessages.length, cur, targetIdx),
      );
      setPendingJumpMsgId(messageId);
      return;
    }
    scrollAndHighlightMessage(messageId);
  };

  useEffect(() => {
    if (!pendingJumpMsgId) return;
    const el = scrollContainerRef.current?.querySelector<HTMLElement>(
      `[data-msg-id="${pendingJumpMsgId.replace(/"/g, '\\"')}"]`,
    );
    if (!el) return;
    scrollAndHighlightMessage(pendingJumpMsgId);
    setPendingJumpMsgId(null);
  }, [pendingJumpMsgId, msgWindow.startIndex]);

  useEffect(() => {
    if (!selectedId || persistedMessages.length === 0 || typeof window === 'undefined') return;
    const match = window.location.hash.match(/^#msg=([^&]+)/);
    if (!match) return;
    const targetId = decodeURIComponent(match[1]);
    if (persistedMessages.some((pm) => pm.id === targetId)) {
      window.setTimeout(() => jumpToMessage(targetId), 120);
    }
  }, [selectedId, persistedMessages.length]);

  const bookmarks = useMemo(() => {
    void bookmarkTick;
    return listMessageBookmarks(selectedId);
  }, [selectedId, bookmarkTick]);

  const bookmarkedIdSet = useMemo(
    () => new Set(bookmarks.map((b) => b.messageId)),
    [bookmarks],
  );

  const compaction = useMemo(() => {
    void compactionTick;
    return getSessionCompaction(selectedId);
  }, [selectedId, compactionTick]);

  const goalMilestones = useMemo(() => {
    void milestoneTick;
    return listGoalMilestones(selectedId);
  }, [selectedId, milestoneTick]);

  const milestoneLabel = (kind: GoalMilestoneKind): string => {
    if (kind === 'complete') return t('goal.milestone.complete');
    if (kind === 'blocked') return t('goal.milestone.blocked');
    if (kind === 'budgetLimited') return t('goal.milestone.budgetLimited');
    if (kind === 'objective_updated') return t('goal.milestone.objectiveUpdated');
    if (kind === 'compaction_storm') return t('goal.milestone.compactionStorm');
    if (kind === 'paused') return t('goal.status.paused');
    return t('goal.status.active');
  };

  const copyMessageAnchorLink = (messageId: string) => {
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}#msg=${encodeURIComponent(messageId)}`;
    void copyTextToClipboard(url);
  };

  const renderCompactionCard = () => {
    if (!compaction || !selectedId) return null;
    const savings = computeCompactionSavings(
      compaction.estimatedTokensBefore,
      compaction.digest,
      compaction.estimatedTokensAfter,
    );
    return (
      <div
        data-testid="context-compaction-card"
        className="my-3 rounded-xl border px-3 py-2 text-xs"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setCompactionExpanded((v) => !v)}
            className="inline-flex cursor-pointer flex-wrap items-center gap-1.5 font-medium"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            {compactionExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
            )}
            <Minimize2 className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>
              {t('contextRing.compactedHeader', {
                count: compaction.messageCount,
                tokens: formatCompactTokens(compaction.estimatedTokensBefore),
              })}
            </span>
            {savings.savedTokens > 0 && (
              <span
                data-testid="context-compaction-savings"
                className="rounded-full bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
              >
                {t('contextRing.savedBadge', {
                  saved: formatCompactTokens(savings.savedTokens),
                  percent: savings.savedPercent,
                })}
              </span>
            )}
          </button>
          <button
            type="button"
            data-testid="context-compaction-restore"
            onClick={() => clearSessionCompaction(selectedId)}
            className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>{t('contextRing.restoreBtn')}</span>
          </button>
        </div>
        {compactionExpanded && (
          <pre
            className="mt-2 max-h-48 overflow-auto rounded-lg border p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {compaction.digest}
          </pre>
        )}
      </div>
    );
  };
  const contextReset = useMemo(() => {
    void resetTick;
    return getSessionContextReset(selectedId);
  }, [selectedId, resetTick]);
  const resetAfterIdFound = Boolean(
    contextReset?.afterMessageId && persistedMessages.some((pm) => pm.id === contextReset.afterMessageId),
  );
  const renderContextResetDivider = () => {
    if (!contextReset || !selectedId) return null;
    return (
      <div
        data-testid="companion-context-reset-divider"
        className="my-3 flex items-center gap-3 text-[11px]"
        style={{ color: 'var(--mo-fg-muted)' }}
      >
        <div className="h-px flex-1" style={{ backgroundColor: 'var(--mo-border-default)' }} />
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Eraser className="h-3 w-3 opacity-75" />
          <span>{t('companionUx3.clear.dividerLabel')}</span>
          <button
            type="button"
            data-testid="companion-context-reset-undo"
            onClick={() => clearSessionContextReset(selectedId)}
            className="mo-hover inline-flex cursor-pointer items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10px] font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>{t('companionUx3.clear.undoBtn')}</span>
          </button>
        </span>
        <div className="h-px flex-1" style={{ backgroundColor: 'var(--mo-border-default)' }} />
      </div>
    );
  };
  const lastMsg = persistedMessages.length > 0 ? persistedMessages[persistedMessages.length - 1] : null;
  const trailingUnansweredRaw =
    !streaming && !arenaState && !chatError && lastMsg?.role === 'user'
      ? (lastMsg.contentText ?? '').trim()
      : '';
  const trailingUnansweredBody = trailingUnansweredRaw
    ? parseUserDisplayParts(trailingUnansweredRaw).bodyText.trim() || trailingUnansweredRaw
    : '';
  const altUnansweredOptions = useMemo(
    () =>
      modelSourceOptions.filter(
        (opt) => opt.value !== modelSelection && opt.value !== 'none',
      ),
    [modelSourceOptions, modelSelection],
  );
  const [unansweredAlt, setUnansweredAlt] = useState('');
  useEffect(() => {
    if (!unansweredAlt || !altUnansweredOptions.some((o) => o.value === unansweredAlt)) {
      const prefOpt =
        altUnansweredOptions.find((o) => o.value.startsWith('local::ollama::')) ??
        altUnansweredOptions.find((o) => o.value.startsWith('cli::')) ??
        altUnansweredOptions[0];
      setUnansweredAlt(prefOpt?.value ?? '');
    }
  }, [altUnansweredOptions, unansweredAlt]);

  const runningTool = [...cliTools].reverse().find((item) => item.status === 'running');
  const isRetryingStatus = streamStatus?.stage === 'retrying';
  const phaseLabel = isRetryingStatus
    ? streamStatus.message
    : runningTool
      ? t('stream.phaseRunningTool')
      : cliThinking && !streamBuffer
        ? t('stream.phaseReasoning')
        : streamBuffer
          ? t('stream.phaseGenerating')
          : streamStatus?.message
            ? streamStatus.message
            : cliTools.length > 0
              ? t('stream.phaseThinkingNext')
              : t('stream.phaseConnecting');
  const showSlowWaitHint =
    !isRetryingStatus &&
    !runningTool &&
    !streamBuffer &&
    streamElapsedSec >= 15;

  const scrollScanRafRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (scrollScanRafRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(scrollScanRafRef.current);
      }
    },
    [],
  );

  return (
    <>
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          const awayFromBottom = distanceFromBottom > 120;
          userPinnedBottomRef.current = distanceFromBottom < 88;
          setShowScrollBottom(awayFromBottom);
          if (!awayFromBottom) {
            setHasNewWhileScrolledUp(false);
          }
          if (Date.now() < jumpSuppressUntilRef.current) return;
          if (scrollScanRafRef.current !== null) return;
          scrollScanRafRef.current = window.requestAnimationFrame(() => {
            scrollScanRafRef.current = null;
            const curEl = scrollContainerRef.current;
            if (!curEl) return;
            const containerTop = curEl.getBoundingClientRect().top;
            const userNodes = curEl.querySelectorAll('[data-role="user"]');
            let candidate: { id: string; snippet: string } | null = null;
            userNodes.forEach((node) => {
              if (!(node instanceof HTMLElement)) return;
              const rect = node.getBoundingClientRect();
              if (rect.bottom < containerTop - 32) {
                const id = node.dataset.msgId;
                if (id) {
                  const text = (node.querySelector('[data-selection-quote-body="1"]')?.textContent ?? '')
                    .replace(/\s+/g, ' ')
                    .trim();
                  candidate = { id, snippet: text.slice(0, 64) };
                }
              }
            });
            setPrevUserAbove((prev) =>
              prev?.id === candidate?.id && prev?.snippet === candidate?.snippet ? prev : candidate,
            );
          });
        }}
        className="relative min-h-0 flex-1 overflow-y-auto"
      >
        <ChatFindInPageBar
          containerRef={scrollContainerRef}
          contentSignature={`${persistedMessages.length}:${streamBuffer.length}`}
        />
        <PrevUserMessageJumpChip
          previewText={prevUserAbove?.snippet || null}
          onJump={() => {
            if (!prevUserAbove) return;
            const targetEl = scrollContainerRef.current?.querySelector(
              `[data-msg-id="${prevUserAbove.id}"]`,
            );
            if (targetEl instanceof HTMLElement) {
              userPinnedBottomRef.current = false;
              jumpSuppressUntilRef.current = Date.now() + 650;
              setPrevUserAbove(null);
              targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
          }}
        />
        <div
          className={`mx-auto flex min-h-full flex-col px-4 py-6 ${arenaState ? 'max-w-5xl' : 'max-w-3xl'}`}
        >
          {activeDmCompanion && onOpenSession && (
            <div
              className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-2.5"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <div className="min-w-0 flex-1">
                <CompanionDmThreadsBar
                  bot={activeDmCompanion}
                  activeSessionId={selectedId}
                  showIdentityPill
                  onSelectSession={(sid) => {
                    if (sid) {
                      onOpenSession(sid);
                    } else {
                      onStartCompanionChat?.(activeDmCompanion);
                    }
                  }}
                  onStartNewChat={() =>
                    (onStartCompanionChat as ((bot: SidebarBotSummary, prompt?: string, opts?: { forceNew?: boolean }) => void) | undefined)?.(
                      activeDmCompanion,
                      undefined,
                      { forceNew: true },
                    )
                  }
                  onSessionsMutated={onSessionsMutated}
                />
              </div>
              {selectedId && persistedMessages.length > 0 && (
                <button
                  type="button"
                  data-testid="companion-clear-context-btn"
                  title={t('companionUx3.clear.btnTooltip')}
                  onClick={() => handleContextResetCommand(selectedId, persistedMessages)}
                  className="mo-hover inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  <Eraser className="h-3 w-3" />
                  <span>{t('companionUx3.clear.btnLabel')}</span>
                </button>
              )}
            </div>
          )}
          {bookmarks.length > 0 && selectedId && (
            <div
              data-testid="pinned-bookmarks-strip"
              className="mb-3 rounded-xl border px-3 py-1.5 text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <button
                type="button"
                onClick={() => setBookmarksExpanded((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 font-medium"
                style={{ color: 'var(--mo-fg-secondary)' }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Bookmark className="h-3 w-3" style={{ color: 'var(--mo-accent-primary)' }} />
                  <span>{t('bookmarks.header', { count: bookmarks.length })}</span>
                </span>
                {bookmarksExpanded ? (
                  <ChevronDown className="h-3 w-3 opacity-70" />
                ) : (
                  <ChevronRight className="h-3 w-3 opacity-70" />
                )}
              </button>
              {bookmarksExpanded && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {bookmarks.map((bm) => (
                    <span
                      key={bm.messageId}
                      className="inline-flex max-w-xs items-center gap-1 rounded-full border py-0.5 pl-2.5 pr-1"
                      style={{
                        backgroundColor: 'var(--mo-bg-canvas)',
                        borderColor: 'var(--mo-border-default)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => jumpToMessage(bm.messageId)}
                        className="min-w-0 cursor-pointer truncate text-left hover:underline"
                        title={bm.excerpt}
                      >
                        {bm.excerpt || bm.role}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeMessageBookmark(selectedId, bm.messageId)}
                        className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-60 hover:opacity-100"
                        aria-label={t('msg.unbookmark')}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="mo-chat-text-scale space-y-6 pb-10">
            {msgWindow.hiddenCount > 0 && (
              <div
                data-testid="load-older-messages-bar"
                className="flex flex-wrap items-center justify-center gap-2 py-1"
              >
                <button
                  type="button"
                  data-testid="load-older-messages-btn"
                  onClick={() => loadOlderMessages(false)}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <span>
                    {t('stream.loadOlderBtn', {
                      count: computeNextLoadBatch(msgWindow.hiddenCount),
                      remaining: msgWindow.hiddenCount,
                    })}
                  </span>
                </button>
                {msgWindow.hiddenCount > MESSAGE_WINDOW_LOAD_STEP && (
                  <button
                    type="button"
                    data-testid="load-all-messages-btn"
                    onClick={() => loadOlderMessages(true)}
                    className="mo-hover inline-flex cursor-pointer items-center rounded-full border px-2.5 py-1 text-xs transition-colors"
                    style={{
                      backgroundColor: 'transparent',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-muted)',
                    }}
                  >
                    <span>{t('stream.loadAllOlderBtn')}</span>
                  </button>
                )}
              </div>
            )}
            {(() => {
              const lastAssistantId = [...persistedMessages].reverse().find((pm) => pm.role === 'assistant')?.id ?? null;
              return visibleMessages.map((m, localIdx) => {
              const msgIdx = msgWindow.startIndex + localIdx;
              if (m.role === 'user') {
                const parsedUser = parseUserDisplayParts(m.contentText ?? '');
                const isEditingThis = editingMsgId === m.id && Boolean(onCommitInlineEdit);
                const subsequentCount = persistedMessages.filter((pm) => pm.seq > m.seq).length;
                const galleryForMsg: LightboxImageItem[] = parsedUser.images
                  .filter((img): img is typeof img & { dataUrl: string } => Boolean(img.dataUrl))
                  .map((img) => ({ src: img.dataUrl, alt: img.name }));
                const isSelected = selectedShareIds.includes(m.id);
                return (
                  <div
                    key={m.id}
                    data-msg-id={m.id}
                    data-role="user"
                    className={`mo-chat-msg-item group flex scroll-mt-14 flex-col items-end ${
                      selectMode ? 'cursor-pointer rounded-2xl p-1 transition-colors' : ''
                    } ${highlightedMsgId === m.id ? 'rounded-2xl ring-2 ring-[var(--mo-accent-primary)] transition-shadow' : ''}`}
                    style={
                      selectMode && isSelected
                        ? { backgroundColor: 'rgba(59, 130, 246, 0.08)' }
                        : undefined
                    }
                    onClick={selectMode ? () => toggleShareId(m.id) : undefined}
                  >
                    {selectMode && (
                      <div className="mb-1 flex items-center gap-1.5 pr-1">
                        <span
                          className="inline-flex h-4 w-4 items-center justify-center rounded border"
                          style={{
                            borderColor: isSelected ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                            backgroundColor: isSelected ? 'var(--mo-accent-primary)' : 'var(--mo-bg-surface)',
                            color: '#ffffff',
                          }}
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                        </span>
                      </div>
                    )}
                    {isEditingThis ? (
                      <InlineUserMessageEditor
                        initialText={parsedUser.bodyText}
                        subsequentCount={subsequentCount}
                        busy={inlineEditBusy}
                        onCancel={() => setEditingMsgId(null)}
                        onSaveAndResend={async (nextText) => {
                          if (!onCommitInlineEdit) return;
                          setInlineEditBusy(true);
                          try {
                            await onCommitInlineEdit(m, nextText);
                            setEditingMsgId(null);
                          } finally {
                            setInlineEditBusy(false);
                          }
                        }}
                      />
                    ) : (
                    <>
                    <div
                      data-selection-quote-body="1"
                      className="mo-user-bubble max-w-[82%] space-y-2 overflow-hidden rounded-3xl px-4 py-2.5 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                      style={{
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {parsedUser.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {parsedUser.attachments.map((att, aIdx) => {
                            if (att.kind === 'pasted-text' && att.content) {
                              return (
                                <button
                                  key={`${att.kind}-${att.label}-${aIdx}`}
                                  type="button"
                                  onClick={() =>
                                    setPreviewPastedText({
                                      title: att.label,
                                      content: att.content!,
                                      lineCount: att.lineCount,
                                    })
                                  }
                                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]"
                                  style={{
                                    backgroundColor: 'var(--mo-bg-surface)',
                                    borderColor: 'var(--mo-border-default)',
                                    color: 'var(--mo-fg-secondary)',
                                  }}
                                  title={t('composer.pastedTextPreviewTitle')}
                                >
                                  <FileText
                                    className="h-3 w-3 shrink-0"
                                    style={{ color: 'var(--mo-accent-primary)' }}
                                  />
                                  <span className="font-medium">{att.label}</span>
                                  {att.lineCount ? (
                                    <span className="font-mono text-[10px] opacity-75">
                                      ({att.lineCount})
                                    </span>
                                  ) : null}
                                </button>
                              );
                            }
                            const canInspect =
                              att.kind === 'file' ||
                              att.kind === 'git-diff' ||
                              att.kind === 'attached-file';
                            if (!canInspect) {
                              return (
                                <span
                                  key={`${att.kind}-${att.label}-${aIdx}`}
                                  className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]"
                                  style={{
                                    backgroundColor: 'var(--mo-bg-surface)',
                                    borderColor: 'var(--mo-border-default)',
                                    color: 'var(--mo-fg-secondary)',
                                  }}
                                >
                                  <FileCode2
                                    className="h-3 w-3 shrink-0"
                                    style={{ color: 'var(--mo-fg-secondary)' }}
                                  />
                                  <span>{att.label}</span>
                                </span>
                              );
                            }
                            return (
                              <button
                                key={`${att.kind}-${att.label}-${aIdx}`}
                                type="button"
                                data-testid={`user-attachment-${att.kind}`}
                                title={att.path || att.label}
                                onClick={() =>
                                  onInspectAttachment(att.kind, att.label, {
                                    path: att.path,
                                    content: att.content,
                                  })
                                }
                                className="mo-hover inline-flex cursor-pointer select-none items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]"
                                style={{
                                  backgroundColor: 'var(--mo-bg-surface)',
                                  borderColor: 'var(--mo-border-default)',
                                  color: 'var(--mo-fg-secondary)',
                                }}
                              >
                                <FileCode2
                                  className="h-3 w-3 shrink-0"
                                  style={{
                                    color:
                                      att.kind === 'attached-file'
                                        ? 'var(--mo-tone-accent-icon)'
                                        : 'var(--mo-fg-secondary)',
                                  }}
                                />
                                <span>{att.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {parsedUser.images.length > 0 && (
                        <UserMessageImageStrip
                          images={parsedUser.images}
                          onOpenGallery={(iIdx) => {
                            const target = parsedUser.images[iIdx];
                            const gIdx = target?.dataUrl
                              ? galleryForMsg.findIndex(
                                  (g) => g.src === target.dataUrl && g.alt === target.name,
                                )
                              : 0;
                            setPreviewGallery({
                              images: galleryForMsg,
                              initialIndex: gIdx >= 0 ? gIdx : 0,
                            });
                          }}
                        />
                      )}
                      {parsedUser.quoteText && (
                        <UserQuoteCard quoteText={parsedUser.quoteText} />
                      )}
                      {parsedUser.bodyText && (
                        <CollapsibleUserMessage text={parsedUser.bodyText} />
                      )}
                    </div>
                    <MessageActionBar
                      role="user"
                      copyText={parsedUser.bodyText}
                      markdownCopyText={formatUserMessageForCopy(m.contentText ?? '')}
                      createdAt={m.createdAt}
                      revealOnHover
                      onQuote={onQuote}
                      onEdit={
                        onCommitInlineEdit && !streaming
                          ? () => setEditingMsgId(m.id)
                          : onEditMessage
                      }
                      onFork={onForkFromMessage ? () => onForkFromMessage(m) : undefined}
                      onRewind={onRewindToMessage ? () => onRewindToMessage(m) : undefined}
                      onStartThread={onStartThreadFromMessage ? () => onStartThreadFromMessage(m) : undefined}
                      bookmarked={bookmarkedIdSet.has(m.id)}
                      onToggleBookmark={
                        selectedId
                          ? () =>
                              toggleMessageBookmark(selectedId, {
                                messageId: m.id,
                                role: 'user',
                                excerpt: parsedUser.bodyText || '',
                                createdAt: m.createdAt ?? Date.now(),
                              })
                          : undefined
                      }
                    />
                    </>
                    )}
                    {contextReset?.afterMessageId === m.id && renderContextResetDivider()}
                  </div>
                );
              }
              const badge = parseUsageBadge(m.usageJson);
              const priorSlice = persistedMessages.slice(0, msgIdx);
              const prevUser = [...priorSlice]
                .reverse()
                .find((pm) => pm.role === 'user' && pm.contentText);
              const turnCompanion = resolveCompanionForTurn(
                prevUser?.contentText,
                m.senderName,
                findLastCompanionName(priorSlice),
                bots,
                activeDmCompanion,
              );
              const persistedTools = parsePersistedToolCalls(m.toolCallsJson);
              const hasBodyText = Boolean((m.contentText ?? '').trim());
              const isSelected = selectedShareIds.includes(m.id);
              return (
                <div
                  key={m.id}
                  data-msg-id={m.id}
                  className={`mo-chat-msg-item space-y-3 ${
                    selectMode ? 'cursor-pointer rounded-2xl p-1 transition-colors' : ''
                  } ${highlightedMsgId === m.id ? 'rounded-2xl p-1 ring-2 ring-[var(--mo-accent-primary)] transition-shadow' : ''}`}
                  style={
                    selectMode && isSelected
                      ? { backgroundColor: 'rgba(59, 130, 246, 0.08)' }
                      : undefined
                  }
                  onClick={selectMode ? () => toggleShareId(m.id) : undefined}
                >
                <div className="flex items-start gap-3.5">
                  {selectMode && (
                    <span
                      className="mt-1.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border"
                      style={{
                        borderColor: isSelected ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                        backgroundColor: isSelected ? 'var(--mo-accent-primary)' : 'var(--mo-bg-surface)',
                        color: '#ffffff',
                      }}
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </span>
                  )}
                  <AssistantAvatar companion={turnCompanion} />
                  <div data-selection-quote-body="1" className="min-w-0 flex-1 space-y-2 pt-0.5">
                    {(persistedTools.length > 0 || (badge?.processNotes?.length ?? 0) > 0) && (
                      <PersistedToolCallsFold
                        tools={persistedTools}
                        processNotes={badge?.processNotes}
                        quietTurn={!hasBodyText}
                      />
                    )}
                    {(hasBodyText || persistedTools.length === 0) && (
                      <RichAnswerCard content={m.contentText ?? ''} />
                    )}
                    {hasBodyText && <DeliverableArtifactCard content={m.contentText ?? ''} />}
                    {(() => {
                      const fromLive = badge?.turnId
                        ? turnChangeSets.find((cs) => cs.turnId === badge.turnId)
                        : undefined;
                      const cs = fromLive ?? badge?.changeSet ?? null;
                      if (!cs || !cs.files.length) return null;
                      return (
                        <TurnChangeSetCard
                          changeSet={cs}
                          t={t}
                          onInspectDiff={() => onInspectChangeSetDiff?.(cs)}
                          onRevert={onRevertChangeSet}
                          onReapply={onReapplyChangeSet}
                        />
                      );
                    })()}
                    {badge?.cloudUnconfigured && (
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                        style={{
                          backgroundColor: 'var(--mo-bg-surface)',
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        <span className="min-w-0 flex-1">
                          {t('stream.cloudKeyMissing')}
                        </span>
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          {onNavigateSection && (
                            <button
                              type="button"
                              onClick={() => onNavigateSection('models')}
                              className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium"
                              style={{
                                backgroundColor: 'var(--mo-composer-bg)',
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-primary)',
                              }}
                            >
                              <span>{t('stream.openModelsBtn')}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const firstLocalOpt = modelSourceOptions.find((opt) =>
                                opt.value.startsWith('local::'),
                              );
                              onSetModelSelection(firstLocalOpt ? firstLocalOpt.value : 'auto');
                              onClearError();
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-90"
                            style={{
                              backgroundColor: 'var(--mo-send-bg)',
                              color: 'var(--mo-send-fg)',
                            }}
                          >
                            <Shuffle className="h-3 w-3" />
                            <span>
                              {t('stream.switchLocalAutoBtn')}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                    <MessageActionBar
                      role="assistant"
                      copyText={
                        stripThinkingTags(m.contentText ?? '').trim() ||
                        persistedTools
                          .map((tc) => `${tc.toolName}${tc.inputPreview ? ` ${tc.inputPreview}` : ''}`)
                          .join('\n')
                      }
                      createdAt={m.createdAt}
                      badge={badge}
                      detectedCliModels={detectedCliModels}
                      onQuote={onQuote}
                      onRegenerate={
                        prevUser?.contentText ? () => onRegenerateMessage(m, prevUser) : undefined
                      }
                      onShareLink={selectedId ? onShareSession : undefined}
                      onCopyMessageLink={selectedId ? () => copyMessageAnchorLink(m.id) : undefined}
                      speaking={readAloud.speakingId === m.id}
                      onToggleReadAloud={
                        readAloud.available && hasBodyText
                          ? () => readAloud.toggleSpeak(m.id, stripThinkingTags(m.contentText ?? ''))
                          : undefined
                      }
                      bookmarked={bookmarkedIdSet.has(m.id)}
                      onToggleBookmark={
                        selectedId
                          ? () =>
                              toggleMessageBookmark(selectedId, {
                                messageId: m.id,
                                role: 'assistant',
                                excerpt: stripThinkingTags(m.contentText ?? ''),
                                createdAt: m.createdAt ?? Date.now(),
                              })
                          : undefined
                      }
                      onFork={onForkFromMessage ? () => onForkFromMessage(m) : undefined}
                      onStartThread={onStartThreadFromMessage ? () => onStartThreadFromMessage(m) : undefined}
                    />
                    {(() => {
                      const matchedBot =
                        (turnCompanion?.name
                          ? bots.find((b) => b.name === turnCompanion.name)
                          : undefined) ??
                        selectedCompanion ??
                        activeDmCompanion;
                      if (!matchedBot) return null;
                      return (
                        <CompanionLearningFooter
                          botId={matchedBot.id}
                          botName={matchedBot.name}
                          messageId={m.id}
                          messageText={stripThinkingTags(m.contentText ?? '')}
                        />
                      );
                    })()}
                    {m.id === lastAssistantId && !streaming && !chatError && !clarificationCard && !trailingUnansweredBody && onQuickSendPrompt && (
                      <NextStepSuggestionsBar
                        content={m.contentText ?? ''}
                        hasChangeSet={Boolean(badge?.changeSet?.files?.length || (badge?.turnId && turnChangeSets.some((cs) => cs.turnId === badge.turnId && cs.files.length > 0)))}
                        onSelectPrompt={onQuickSendPrompt}
                      />
                    )}
                  </div>
                </div>
                {compaction?.afterMessageId === m.id && renderCompactionCard()}
                {contextReset?.afterMessageId === m.id && renderContextResetDivider()}
                </div>
              );
            });
            })()}
            {compaction &&
              !persistedMessages.some((pm) => pm.id === compaction.afterMessageId) &&
              renderCompactionCard()}
            {contextReset && !resetAfterIdFound && renderContextResetDivider()}

            {goalMilestones.length > 0 && selectedId && (
              <div className="my-2 space-y-1.5">
                {goalMilestones.map((ms) => {
                  const isGood = ms.kind === 'complete';
                  const isWarn =
                    ms.kind === 'blocked' ||
                    ms.kind === 'budgetLimited' ||
                    ms.kind === 'compaction_storm';
                  const border = isGood
                    ? 'rgba(22,163,74,0.3)'
                    : isWarn
                      ? 'rgba(220,38,38,0.28)'
                      : 'var(--mo-border-default)';
                  const bg = isGood
                    ? 'rgba(22,163,74,0.06)'
                    : isWarn
                      ? 'rgba(220,38,38,0.05)'
                      : 'var(--mo-bg-elevated)';
                  const color = isGood
                    ? '#16a34a'
                    : isWarn
                      ? '#dc2626'
                      : 'var(--mo-fg-secondary)';
                  return (
                    <div
                      key={ms.id}
                      data-testid="goal-milestone-card"
                      className="flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1 text-[11px]"
                      style={{ borderColor: border, backgroundColor: bg }}
                    >
                      <span className="shrink-0 font-medium" style={{ color }}>
                        {milestoneLabel(ms.kind)}
                      </span>
                      <span
                        className="min-w-0 flex-1 truncate"
                        style={{ color: 'var(--mo-fg-primary)' }}
                        title={ms.objective}
                      >
                        {ms.objective}
                      </span>
                      {(ms.turnsUsed > 0 || ms.tokensUsed > 0) && (
                        <span
                          className="shrink-0 font-mono text-[10px] tabular-nums"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          {ms.turnsUsed > 0 ? `#${ms.turnsUsed}` : ''}
                          {ms.turnsUsed > 0 && ms.tokensUsed > 0 ? ' · ' : ''}
                          {ms.tokensUsed > 0 ? formatCompactTokens(ms.tokensUsed) : ''}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={t('goal.actions.dismiss')}
                        onClick={() => dismissGoalMilestone(selectedId, ms.id)}
                        className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {arenaState && (
              <WorkspaceArenaCard
                arenaState={arenaState}
                streamElapsedSec={streamElapsedSec}
                onRetryArenaSlots={onRetryArenaSlots}
                onDismiss={onDismissArena}
                onAdoptWinner={onAdoptArenaWinner}
                onStartDebate={onStartDebate}
                onAdoptConsensus={onAdoptConsensus}
                modelSourceOptions={modelSourceOptions}
                judgeSelection={judgeSelection}
                renderSlotTools={renderArenaToolTimeline}
              />
            )}
            {inlineSquadNode}

            {inlineSetupCards.map((card) => (
              <WorkspaceInlineSetupCard
                key={card.id}
                card={card}
                onDismiss={onDismissSetupCard}
                onEditField={onEditSetupField}
                onExecute={onExecuteSetupCard}
                onStartCompanionChat={onStartCompanionChat}
                onOpenSession={onOpenSession}
              />
            ))}

            {optimisticUserText && (() => {
              const parsedOpt = parseUserDisplayParts(optimisticUserText);
              const optGallery: LightboxImageItem[] = parsedOpt.images
                .filter((img): img is typeof img & { dataUrl: string } => Boolean(img.dataUrl))
                .map((img) => ({ src: img.dataUrl, alt: img.name }));
              return (
                <div className="flex justify-end">
                  <div
                    className="mo-user-bubble max-w-[82%] space-y-2 overflow-hidden rounded-3xl px-4 py-2.5 leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                    style={{
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    {parsedOpt.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {parsedOpt.attachments.map((att, aIdx) => {
                          const canInspect =
                            att.kind === 'file' ||
                            att.kind === 'git-diff' ||
                            att.kind === 'attached-file';
                          if (att.kind === 'pasted-text' && att.content) {
                            return (
                              <button
                                key={`${att.kind}-${att.label}-${aIdx}`}
                                type="button"
                                onClick={() =>
                                  setPreviewPastedText({
                                    title: att.label,
                                    content: att.content!,
                                    lineCount: att.lineCount,
                                  })
                                }
                                className="mo-hover inline-flex cursor-pointer select-none items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]"
                                style={{
                                  backgroundColor: 'var(--mo-bg-surface)',
                                  borderColor: 'var(--mo-border-default)',
                                  color: 'var(--mo-fg-secondary)',
                                }}
                                title={t('composer.pastedTextPreviewTitle')}
                              >
                                <FileText
                                  className="h-3 w-3 shrink-0"
                                  style={{ color: 'var(--mo-accent-primary)' }}
                                />
                                <span className="font-medium">{att.label}</span>
                              </button>
                            );
                          }
                          if (!canInspect) {
                            return (
                              <span
                                key={`${att.kind}-${att.label}-${aIdx}`}
                                className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]"
                                style={{
                                  backgroundColor: 'var(--mo-bg-surface)',
                                  borderColor: 'var(--mo-border-default)',
                                  color: 'var(--mo-fg-secondary)',
                                }}
                              >
                                <FileCode2
                                  className="h-3 w-3 shrink-0"
                                  style={{ color: 'var(--mo-fg-secondary)' }}
                                />
                                <span>{att.label}</span>
                              </span>
                            );
                          }
                          return (
                            <button
                              key={`${att.kind}-${att.label}-${aIdx}`}
                              type="button"
                              data-testid={`user-attachment-${att.kind}`}
                              title={att.path || att.label}
                              onClick={() =>
                                onInspectAttachment(att.kind, att.label, {
                                  path: att.path,
                                  content: att.content,
                                })
                              }
                              className="mo-hover inline-flex cursor-pointer select-none items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]"
                              style={{
                                backgroundColor: 'var(--mo-bg-surface)',
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                            >
                              <FileCode2
                                className="h-3 w-3 shrink-0"
                                style={{
                                  color:
                                    att.kind === 'attached-file'
                                      ? 'var(--mo-tone-accent-icon)'
                                      : 'var(--mo-fg-secondary)',
                                }}
                              />
                              <span>{att.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {parsedOpt.images.length > 0 && (
                      <UserMessageImageStrip
                        images={parsedOpt.images}
                        onOpenGallery={(iIdx) => {
                          if (optGallery.length === 0) return;
                          setPreviewGallery({
                            images: optGallery,
                            initialIndex: Math.min(iIdx, optGallery.length - 1),
                          });
                        }}
                      />
                    )}
                    {parsedOpt.bodyText && <div>{parsedOpt.bodyText}</div>}
                  </div>
                </div>
              );
            })()}

            {streaming && !arenaState && (
              <div className="flex items-start gap-3.5">
                <AssistantAvatar
                  companion={resolveCompanionForTurn(
                    null,
                    null,
                    streamingCompanionName ??
                      attachedChips.find((c) => c.type === 'bot')?.label ??
                      activeDmCompanion?.name ??
                      findLastCompanionName(persistedMessages),
                    bots,
                    activeDmCompanion,
                  )}
                  pulsing
                />
                <div className="min-w-0 flex-1 space-y-2 pt-0.5">
                  {liveToolTimelineNode}
                  {livePermissionNode}
                  {cliThinking && (
                    <ThinkingBlockCard
                      text={cliThinking}
                      closed={Boolean(streamBuffer)}
                      isStreaming={!streamBuffer}
                      elapsedSec={streamElapsedSec}
                    />
                  )}
                  {streamBuffer && <RichAnswerCard content={streamBuffer} isStreaming />}
                  <div
                    data-testid="stream-phase-bar"
                    className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    <span className="mo-bounce-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    <span
                      className={`truncate font-medium ${
                        isRetryingStatus ? 'text-amber-600 dark:text-amber-400' : ''
                      }`}
                      style={isRetryingStatus ? undefined : { color: 'var(--mo-fg-secondary)' }}
                    >
                      {phaseLabel}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums">
                      {streamElapsedSec.toFixed(1)}s
                    </span>
                    {isRetryingStatus && streamStatus?.detail && (
                      <span className="max-w-[260px] truncate opacity-75" title={streamStatus.detail}>
                        · {streamStatus.detail}
                      </span>
                    )}
                    {showSlowWaitHint && (
                      <span className="text-[10.5px] opacity-75">
                        · {t('stream.slowWaitHint')}
                      </span>
                    )}
                    {liveUsage && (liveUsage.inputTokens > 0 || liveUsage.outputTokens > 0) && (
                      <span className="shrink-0 font-mono tabular-nums">
                        · {formatCompactTokens(liveUsage.inputTokens + liveUsage.outputTokens)} tok
                        {streamElapsedSec > 0.4 && liveUsage.outputTokens > 0
                          ? ` · ${(liveUsage.outputTokens / streamElapsedSec).toFixed(1)} tok/s`
                          : ''}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {chatError && <div className="mt-2">{errorBannerNode}</div>}
          {clarificationCard && dismissedAskMsgId !== clarificationCard.messageId && !chatError && (
            <AskUserQuestionCard
              card={clarificationCard}
              streaming={streaming}
              onSendAnswer={async (answer) => {
                if (onQuickSendPrompt) {
                  const res = await onQuickSendPrompt(answer);
                  if (res === false) return false;
                  setDismissedAskMsgId(clarificationCard.messageId);
                  return res;
                }
                setDismissedAskMsgId(clarificationCard.messageId);
                onEditMessage(answer);
                return undefined;
              }}
              onInsertIntoComposer={(answer) => {
                setDismissedAskMsgId(clarificationCard.messageId);
                onEditMessage(answer);
              }}
              onDismiss={() => setDismissedAskMsgId(clarificationCard.messageId)}
            />
          )}
          {onContinueInterrupted && !trailingUnansweredBody && (
            <InterruptedTurnBanner
              sessionId={selectedId}
              streaming={streaming}
              hasMessages={persistedMessages.length > 0}
              persistedInterrupted={Boolean(
                lastMsg?.role === 'assistant' && parseUsageBadge(lastMsg.usageJson)?.interrupted,
              )}
              interruptedMessageId={lastMsg?.id ?? null}
              onContinue={onContinueInterrupted}
            />
          )}
          {trailingUnansweredBody && onRetryUnanswered && (
            <div
              data-testid="unanswered-turn-recovery"
              className="mt-1 flex flex-wrap items-center justify-end gap-2 rounded-xl border px-3 py-2 text-xs"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <span className="mr-auto text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('stream.unansweredHint')}
              </span>
              <button
                type="button"
                data-testid="unanswered-retry-btn"
                onClick={() => {
                  clearSessionInterrupted(selectedId);
                  onRetryUnanswered(trailingUnansweredRaw);
                }}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-composer-bg)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <RefreshCw className="h-3 w-3" />
                <span>{t('stream.retryBtn')}</span>
              </button>
              {altUnansweredOptions.length > 0 && unansweredAlt && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="w-40">
                    <UiSelect
                      variant="toolbar"
                      align="right"
                      minMenuWidth={300}
                      ariaLabel={t('stream.pickAltModelAria')}
                      value={unansweredAlt}
                      onChange={setUnansweredAlt}
                      options={altUnansweredOptions}
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="unanswered-switch-retry-btn"
                    onClick={() => {
                      clearSessionInterrupted(selectedId);
                      onRetryUnanswered(trailingUnansweredRaw, unansweredAlt);
                    }}
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--mo-send-bg)',
                      color: 'var(--mo-send-fg)',
                    }}
                  >
                    <Shuffle className="h-3 w-3" />
                    <span>{t('stream.switchRetryBtn')}</span>
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => onEditMessage(trailingUnansweredBody)}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-composer-bg)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <Pencil className="h-3 w-3" />
                <span>{t('stream.editBtn')}</span>
              </button>
            </div>
          )}
          {compacting && (
            <div
              data-testid="context-compacting-banner"
              className="my-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-composer-border-focus)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--mo-accent-primary)' }} />
              <span>{t('contextRing.compactingBanner')}</span>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
        <SelectionQuotePopover
          containerRef={scrollContainerRef}
          onQuoteSelection={onQuote}
        />
      </div>
      <MessageNavRail
        messages={persistedMessages}
        onJumpToMessage={(msgId) => {
          userPinnedBottomRef.current = false;
          jumpToMessage(msgId);
        }}
      />
      </div>

      <div
        className="relative shrink-0 px-4 pb-4 pt-3"
        style={{
          background: 'linear-gradient(to top, var(--mo-bg-canvas) 84%, transparent)',
        }}
      >
        <JumpToBottomPill
          visible={showScrollBottom}
          hasNewContent={hasNewWhileScrolledUp}
          streaming={streaming}
          onJumpToBottom={() => {
            userPinnedBottomRef.current = true;
            setShowScrollBottom(false);
            setHasNewWhileScrolledUp(false);
            bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
          }}
        />

        <div className="mx-auto max-w-3xl">
          <PinnedPlanTodoBar
            sessionId={selectedId}
            plan={sessionPlan}
            streaming={streaming}
            onContinueNextStep={
              onQuickSendPrompt
                ? (step) => onQuickSendPrompt(t('planBar.continueStepPrompt', { step }))
                : undefined
            }
            onQuoteStep={onQuote}
          />
          {selectMode && (
            <ShareSelectionBar
              selectedCount={selectedShareIds.length}
              totalCount={persistedMessages.length}
              allSelected={
                persistedMessages.length > 0 && selectedShareIds.length === persistedMessages.length
              }
              onToggleSelectAll={() => {
                if (selectedShareIds.length === persistedMessages.length) {
                  setSelectedShareIds([]);
                } else {
                  setSelectedShareIds(persistedMessages.map((pm) => pm.id));
                }
              }}
              onCopyMarkdown={() => {
                const md = formatMessagesAsMarkdown(buildSelectedShareMessages());
                void copyTextToClipboard(md);
              }}
              onDownloadMarkdown={() => {
                const md = formatMessagesAsMarkdown(buildSelectedShareMessages());
                downloadBlobFile(new Blob([md], { type: 'text/markdown;charset=utf-8' }), 'mateone-chat.md');
              }}
              onCopyImage={async () => {
                const blob = await renderMessagesToSharePng(buildSelectedShareMessages(), {
                  theme: resolvedAppearance === 'light' ? 'light' : 'dark',
                });
                const ok = await copyPngBlobToClipboard(blob);
                if (!ok) {
                  downloadBlobFile(blob, 'mateone-share.png');
                }
              }}
              onDownloadImage={async () => {
                const blob = await renderMessagesToSharePng(buildSelectedShareMessages(), {
                  theme: resolvedAppearance === 'light' ? 'light' : 'dark',
                });
                downloadBlobFile(blob, 'mateone-share.png');
              }}
              onCancel={() => {
                setSelectMode(false);
                setSelectedShareIds([]);
              }}
            />
          )}
          {composerNode}
        </div>
      </div>
      <ImageLightboxModal
        images={previewGallery?.images}
        initialIndex={previewGallery?.initialIndex ?? 0}
        onClose={() => setPreviewGallery(null)}
      />
      <PastedTextPreviewModal
        open={Boolean(previewPastedText)}
        title={previewPastedText?.title ?? ''}
        content={previewPastedText?.content ?? ''}
        lineCount={previewPastedText?.lineCount}
        onClose={() => setPreviewPastedText(null)}
      />
    </>
  );
}
