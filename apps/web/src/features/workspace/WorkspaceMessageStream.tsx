import { useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react';
import { ArrowDown, FileCode2, Pencil, RefreshCw, Shuffle } from 'lucide-react';
import { RichAnswerCard, ThinkingBlockCard } from '../../components/RichAnswerCard';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import { UiSelect, type UiSelectOption } from '../../components/ui';
import type { TurnChangeSetItem } from '../../lib/engineeringApi';
import type { AttachedContextChip, BotSummary } from './composerPalette';
import { MessageActionBar } from './MessageActionBar';
import { MessageNavRail } from './MessageNavRail';
import { SelectionQuotePopover } from './SelectionQuotePopover';
import { formatCompactTokens } from './sessionTelemetry';
import { TurnChangeSetCard } from './TurnChangeSetCard';
import { WorkspaceArenaCard } from './WorkspaceArenaCard';
import { WorkspaceInlineSetupCard } from './WorkspaceInlineSetupCard';
import { AssistantAvatar, UserQuoteCard } from './WorkspaceMessageComponents';
import {
  findLastCompanionName,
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
  onInspectChangeSetDiff?: () => void;
  chatError: string | null;
  errorBannerNode: ReactNode;
  composerNode: ReactNode;
  isZh: boolean;
  t: (key: string) => string;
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
    onInspectChangeSetDiff,
    chatError,
    errorBannerNode,
    composerNode,
    isZh,
    t,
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
    onForkFromMessage,
    onRewindToMessage,
    onStartThreadFromMessage,
  } = props;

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
    ? `${isZh ? '正在执行工具' : 'Running tool'} · ${runningTool.name}`
    : cliThinking && !streamBuffer
      ? isZh
        ? '正在深度思考'
        : 'Reasoning'
      : streamBuffer
        ? isZh
          ? '正在生成回复'
          : 'Generating'
        : isZh
          ? '正在连接模型'
          : 'Connecting';

  return (
    <>
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          userPinnedBottomRef.current = distanceFromBottom < 88;
          setShowScrollBottom(distanceFromBottom > 120);
        }}
        className="relative min-h-0 flex-1 overflow-y-auto"
      >
        <div
          className={`mx-auto flex min-h-full flex-col px-4 py-6 ${arenaState ? 'max-w-5xl' : 'max-w-3xl'}`}
        >
          <div className="space-y-6 pb-6">
            {persistedMessages.map((m, msgIdx) => {
              if (m.role === 'user') {
                const parsedUser = parseUserDisplayParts(m.contentText ?? '');
                return (
                  <div key={m.id} data-msg-id={m.id} className="group flex flex-col items-end">
                    <div
                      data-selection-quote-body="1"
                      className="max-w-[82%] space-y-2 rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                      style={{
                        backgroundColor: 'var(--mo-bg-elevated)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {parsedUser.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {parsedUser.attachments.map((att, aIdx) => {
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
                      {parsedUser.quoteText && (
                        <UserQuoteCard quoteText={parsedUser.quoteText} isZh={isZh} />
                      )}
                      <div>{parsedUser.bodyText}</div>
                    </div>
                    <MessageActionBar
                      role="user"
                      copyText={parsedUser.bodyText}
                      createdAt={m.createdAt}
                      revealOnHover
                      onQuote={onQuote}
                      onEdit={onEditMessage}
                      onFork={onForkFromMessage ? () => onForkFromMessage(m) : undefined}
                      onRewind={onRewindToMessage ? () => onRewindToMessage(m) : undefined}
                      onStartThread={onStartThreadFromMessage ? () => onStartThreadFromMessage(m) : undefined}
                    />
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
              return (
                <div key={m.id} data-msg-id={m.id} className="flex items-start gap-3.5">
                  <AssistantAvatar companion={turnCompanion} />
                  <div data-selection-quote-body="1" className="min-w-0 flex-1 space-y-2 pt-0.5 text-sm">
                    <RichAnswerCard content={m.contentText ?? ''} />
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
                          {isZh
                            ? '云端模型未配置上游 Key（未扣费），可前往配置或切换本地引擎。'
                            : 'Cloud upstream API key is not configured (not billed). Configure a key or switch to local Ollama / Auto.'}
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
                              <span>{isZh ? '前往模型配置' : 'Open Models'}</span>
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
                              {isZh ? '切到本地 Ollama / 自动' : 'Switch to Local Ollama / Auto'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                    <MessageActionBar
                      role="assistant"
                      copyText={stripThinkingTags(m.contentText ?? '')}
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
                  </div>
                </div>
              );
            })}

            {arenaState && (
              <WorkspaceArenaCard
                arenaState={arenaState}
                isZh={isZh}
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
                isZh={isZh}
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
                {isZh ? '这条提问尚未收到回复' : 'No reply received yet'}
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
                <span>{isZh ? '重试' : 'Retry'}</span>
              </button>
              {altUnansweredOptions.length > 0 && unansweredAlt && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="w-40">
                    <UiSelect
                      variant="toolbar"
                      ariaLabel={isZh ? '选择其他模型重发' : 'Switch model to resend'}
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
                    <span>{isZh ? '换模型重发' : 'Switch & Retry'}</span>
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
                <span>{isZh ? '编辑' : 'Edit'}</span>
              </button>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
        <SelectionQuotePopover
          containerRef={scrollContainerRef}
          isZh={isZh}
          onQuoteSelection={onQuote}
        />
        <MessageNavRail
          messages={persistedMessages}
          isZh={isZh}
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
        {showScrollBottom && (
          <button
            type="button"
            onClick={() => {
              userPinnedBottomRef.current = true;
              setShowScrollBottom(false);
              bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="mo-hover absolute -top-9 left-1/2 z-20 flex h-8 w-8 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border shadow-md"
            style={{
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-composer-border)',
              color: 'var(--mo-fg-secondary)',
            }}
            aria-label={t('chat.scrollToBottom')}
            title={t('chat.scrollToBottom')}
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
        )}

        <div className="mx-auto max-w-3xl">{composerNode}</div>
      </div>
    </>
  );
}
