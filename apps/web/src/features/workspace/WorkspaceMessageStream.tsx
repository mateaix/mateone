import { useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react';
import { Check, Eraser, FileCode2, FileText, Image as ImageIcon, Pencil, RefreshCw, RotateCcw, Shuffle } from 'lucide-react';
import { copyTextToClipboard } from '../../lib/clipboard';
import { useTheme } from '../../theme';
import { useI18n, type I18nParams } from '../../i18n';
import { RichAnswerCard, ThinkingBlockCard } from '../../components/RichAnswerCard';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import { UiSelect, type UiSelectOption } from '../../components/ui';
import type { TurnChangeSetItem } from '../../lib/engineeringApi';
import type { AttachedContextChip, BotSummary } from './composerPalette';
import { MessageActionBar } from './MessageActionBar';
import { MessageNavRail } from './MessageNavRail';
import { SelectionQuotePopover } from './SelectionQuotePopover';
import { formatCompactTokens } from './sessionTelemetry';
import { syncSessionActivitySnapshot } from './usageActivityStore';
import { TurnChangeSetCard } from './TurnChangeSetCard';
import { PersistedToolCallsFold } from './PersistedToolCallsFold';
import { CompanionDmThreadsBar } from './CompanionDmThreadsBar';
import { CompanionLearningFooter } from './CompanionLearningFooter';
import {
  CONTEXT_RESET_UPDATED_EVENT,
  clearSessionContextReset,
  findCompanionIdForDmSession,
  getSessionContextReset,
  handleContextResetCommand,
} from '../bots/companionUxStore';
import { normalizeBotProfile } from '../bots/companionTypes';
import { WorkspaceArenaCard } from './WorkspaceArenaCard';
import { AskUserQuestionCard } from './AskUserQuestionCard';
import { extractLatestClarificationCard } from './askUserQuestionParser';
import { ChatFindInPageBar } from './ChatFindInPageBar';
import { CollapsibleUserMessage } from './CollapsibleUserMessage';
import { InlineUserMessageEditor } from './InlineUserMessageEditor';
import { InterruptedTurnBanner } from './InterruptedTurnBanner';
import { PinnedPlanTodoBar } from './PinnedPlanTodoBar';
import { deriveLatestSessionPlan } from './planTodoProjection';
import {
  copyPngBlobToClipboard,
  downloadBlobFile,
  extractShareableMessageText,
  formatMessagesAsMarkdown,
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

export interface WorkspaceMessageStreamProps<TTool extends { status: string; name: string }> {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  bottomRef: RefObject<HTMLDivElement | null>;
  userPinnedBottomRef: RefObject<boolean>;
  showScrollBottom: boolean;
  setShowScrollBottom: (v: boolean) => void;
  persistedMessages: SessionMessage[];
  arenaState: ArenaState<TTool> | null;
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
  streamElapsedSec: number;
  livePermissionNode?: ReactNode;
  liveUsage?: { inputTokens: number; outputTokens: number };
  turnChangeSets?: TurnChangeSetItem[];
  onRevertChangeSet?: (turnId: string, path?: string) => Promise<void>;
  onReapplyChangeSet?: (turnId: string, path?: string) => Promise<void>;
  onInspectChangeSetDiff?: () => void;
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
  onInspectAttachment: (kind: string, label: string) => void;
  onQuote: (text: string) => void;
  onEditMessage: (text: string) => void;
  onCommitInlineEdit?: (msg: SessionMessage, nextText: string) => Promise<void>;
  onContinueInterrupted?: () => void;
  onQuickSendPrompt?: (prompt: string) => void;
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

export function WorkspaceMessageStream<TTool extends { status: string; name: string }>(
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

  const activeDmCompanion = useMemo<SidebarBotSummary | null>(() => {
    if (selectedCompanion) return selectedCompanion;
    const ownerId = findCompanionIdForDmSession(selectedId);
    if (ownerId) {
      const found = bots.find((b) => b.id === ownerId);
      if (found) return found as SidebarBotSummary;
    }
    if (selectedId) {
      const canonical = bots.find((b) => normalizeBotProfile(b).avatar.canonicalSessionId === selectedId);
      if (canonical) return canonical as SidebarBotSummary;
    }
    return null;
  }, [selectedCompanion, selectedId, bots]);

  const { t } = useI18n();
  const { resolvedAppearance } = useTheme();
  const [selectMode, setSelectMode] = useState(false);
  const [selectedShareIds, setSelectedShareIds] = useState<string[]>([]);
  const [dismissedAskMsgId, setDismissedAskMsgId] = useState<string | null>(null);
  const [resetTick, setResetTick] = useState(0);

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
  }, [selectedId, persistedMessages]);

  useEffect(() => {
    setSelectMode(false);
    setSelectedShareIds([]);
    setDismissedAskMsgId(null);
  }, [selectedId]);

  useEffect(() => {
    const onToggle = () => {
      setSelectMode((v) => {
        if (v) setSelectedShareIds([]);
        return !v;
      });
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectMode && !document.querySelector('[role="dialog"]')) {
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
      .map((pm) => ({
        id: pm.id,
        role: pm.role === 'user' ? 'user' : 'assistant',
        text: extractShareableMessageText(
          pm.role === 'user' ? 'user' : 'assistant',
          pm.contentText ?? '',
        ),
        createdAt: pm.createdAt,
      }));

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
    window.addEventListener(CONTEXT_RESET_UPDATED_EVENT, bump);
    window.addEventListener('storage', bump);
    return () => {
      window.removeEventListener(CONTEXT_RESET_UPDATED_EVENT, bump);
      window.removeEventListener('storage', bump);
    };
  }, []);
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
  const phaseLabel = runningTool
    ? `${t('stream.phaseRunningTool')} · ${runningTool.name}`
    : cliThinking && !streamBuffer
      ? t('stream.phaseReasoning')
      : streamBuffer
        ? t('stream.phaseGenerating')
        : t('stream.phaseConnecting');

  return (
    <>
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
          const containerTop = el.getBoundingClientRect().top;
          const userNodes = el.querySelectorAll('[data-role="user"]');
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
          setPrevUserAbove(candidate);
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
                  onSelectSession={(sid) => {
                    if (sid) {
                      onOpenSession(sid);
                    } else {
                      onStartCompanionChat?.(activeDmCompanion);
                    }
                  }}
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
          <div className="mo-chat-text-scale space-y-6 pb-6">
            {persistedMessages.map((m, msgIdx) => {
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
                    className={`group flex flex-col items-end ${
                      selectMode ? 'cursor-pointer rounded-2xl p-1 transition-colors' : ''
                    }`}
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
                      className="mo-user-bubble max-w-[82%] space-y-2 rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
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
                            const canInspect = att.kind === 'file' || att.kind === 'git-diff';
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
                                onClick={() => onInspectAttachment(att.kind, att.label)}
                                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]"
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
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {parsedUser.images.length > 0 && (
                        <div className="flex flex-wrap gap-2" data-testid="message-image-strip">
                          {parsedUser.images.map((img, iIdx) =>
                            img.dataUrl ? (
                              <button
                                key={`${img.name}-${iIdx}`}
                                type="button"
                                onClick={() => {
                                  const gIdx = galleryForMsg.findIndex(
                                    (g) => g.src === img.dataUrl && g.alt === img.name,
                                  );
                                  setPreviewGallery({
                                    images: galleryForMsg,
                                    initialIndex: gIdx >= 0 ? gIdx : 0,
                                  });
                                }}
                                className="group block h-24 w-24 cursor-pointer overflow-hidden rounded-xl border"
                                style={{ borderColor: 'var(--mo-border-default)' }}
                                title={img.name}
                              >
                                <img
                                  src={img.dataUrl}
                                  alt={img.name}
                                  className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                                />
                              </button>
                            ) : (
                              <span
                                key={`${img.name}-${iIdx}`}
                                className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]"
                                style={{
                                  backgroundColor: 'var(--mo-bg-surface)',
                                  borderColor: 'var(--mo-border-default)',
                                  color: 'var(--mo-fg-secondary)',
                                }}
                                title={img.path || img.name}
                              >
                                <ImageIcon className="h-3 w-3 shrink-0" />
                                <span>{img.name}</span>
                              </span>
                            ),
                          )}
                        </div>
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
                selectedCompanion,
              );
              const persistedTools = parsePersistedToolCalls(m.toolCallsJson);
              const hasBodyText = Boolean((m.contentText ?? '').trim());
              const isSelected = selectedShareIds.includes(m.id);
              return (
                <div
                  key={m.id}
                  data-msg-id={m.id}
                  className={`space-y-3 ${
                    selectMode ? 'cursor-pointer rounded-2xl p-1 transition-colors' : ''
                  }`}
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
                  <div data-selection-quote-body="1" className="min-w-0 flex-1 space-y-2 pt-0.5 text-sm">
                    {persistedTools.length > 0 && (
                      <PersistedToolCallsFold tools={persistedTools} quietTurn={!hasBodyText} />
                    )}
                    {(hasBodyText || persistedTools.length === 0) && (
                      <RichAnswerCard content={m.contentText ?? ''} />
                    )}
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
                          onInspectDiff={() => onInspectChangeSetDiff?.()}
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
                  </div>
                </div>
                {contextReset?.afterMessageId === m.id && renderContextResetDivider()}
                </div>
              );
            })}
            {contextReset && !resetAfterIdFound && renderContextResetDivider()}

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

            {optimisticUserText && (
              <div className="flex justify-end">
                <div
                  className="max-w-[82%] rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                  style={{
                    backgroundColor: 'var(--mo-bg-elevated)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  {optimisticUserText}
                </div>
              </div>
            )}

            {streaming && !arenaState && (
              <div className="flex items-start gap-3.5">
                <AssistantAvatar
                  companion={resolveCompanionForTurn(
                    null,
                    null,
                    streamingCompanionName ??
                      attachedChips.find((c) => c.type === 'bot')?.label ??
                      selectedCompanion?.name ??
                      findLastCompanionName(persistedMessages),
                    bots,
                    selectedCompanion,
                  )}
                  pulsing
                />
                <div className="min-w-0 flex-1 space-y-2 pt-0.5 text-sm">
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
                    className="flex items-center gap-2 pt-0.5 text-[11px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    <span className="mo-bounce-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    <span
                      className="truncate font-medium"
                      style={{ color: 'var(--mo-fg-secondary)' }}
                    >
                      {phaseLabel}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums">
                      {streamElapsedSec.toFixed(1)}s
                    </span>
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
              onSendAnswer={(answer) => {
                setDismissedAskMsgId(clarificationCard.messageId);
                if (onQuickSendPrompt) {
                  onQuickSendPrompt(answer);
                } else {
                  onEditMessage(answer);
                }
              }}
              onInsertIntoComposer={(answer) => {
                setDismissedAskMsgId(clarificationCard.messageId);
                onEditMessage(answer);
              }}
              onDismiss={() => setDismissedAskMsgId(clarificationCard.messageId)}
            />
          )}
          {onContinueInterrupted && (
            <InterruptedTurnBanner
              sessionId={selectedId}
              streaming={streaming}
              hasMessages={persistedMessages.length > 0}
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
                onClick={() => onRetryUnanswered(trailingUnansweredRaw)}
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
                      ariaLabel={t('stream.pickAltModelAria')}
                      value={unansweredAlt}
                      onChange={setUnansweredAlt}
                      options={altUnansweredOptions}
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="unanswered-switch-retry-btn"
                    onClick={() => onRetryUnanswered(trailingUnansweredRaw, unansweredAlt)}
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
          <div ref={bottomRef} />
        </div>
        <SelectionQuotePopover
          containerRef={scrollContainerRef}
          onQuoteSelection={onQuote}
        />
        <MessageNavRail
          messages={persistedMessages}
          onJumpToMessage={(msgId) => {
            const targetEl = scrollContainerRef.current?.querySelector(`[data-msg-id="${msgId}"]`);
            if (targetEl instanceof HTMLElement) {
              userPinnedBottomRef.current = false;
              targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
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
