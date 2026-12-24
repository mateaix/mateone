import { useEffect, useState } from 'react';
import { Activity, MessageSquare, MessageSquareQuote } from 'lucide-react';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { useI18n } from '../../i18n';
import { CompanionAvatar } from './CompanionAvatar';
import type { GroupThreadSummary } from './botGroupThreads';
import {
  getGroupMessageReactions,
  parseGroupMessageMeta,
  parseLayeredMentions,
  toggleGroupMessageReaction,
  type GroupQuoteMeta,
  type GroupReactionsMap,
} from './companionUxStore';
import type { BotGroupMessage, NormalizedBotProfile } from './companionTypes';

const QUICK_EMOJIS = ['👍', '✅', '👀', '🎉'];

function renderLayeredText(text: string, memberNames: string[]) {
  const segments = parseLayeredMentions(text, memberNames);
  return segments.map((seg, idx) => {
    if (!seg.kind) return <span key={idx}>{seg.text}</span>;
    if (seg.kind === 'self') {
      return (
        <span
          key={idx}
          data-testid="mention-self"
          className="mx-0.5 inline-block rounded-md bg-blue-500/20 px-1 py-px font-semibold text-blue-600 dark:text-blue-400"
        >
          {seg.text}
        </span>
      );
    }
    if (seg.kind === 'all') {
      return (
        <span
          key={idx}
          data-testid="mention-all"
          className="mx-0.5 inline-block rounded-md bg-amber-500/20 px-1 py-px font-semibold text-amber-700 dark:text-amber-300"
        >
          {seg.text}
        </span>
      );
    }
    return (
      <span
        key={idx}
        data-testid="mention-bot"
        className="mx-0.5 inline-block rounded-md px-1 py-px font-medium"
        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-accent-primary)' }}
      >
        {seg.text}
      </span>
    );
  });
}

export function BotGroupMessageItem({
  groupId,
  message,
  botInfo,
  memberNames,
  actorLabel,
  threadSummary,
  threadResponders,
  onOpenThread,
  onMentionMember,
  onQuoteMessage,
  onInspectTrace,
}: {
  groupId: string;
  message: BotGroupMessage;
  botInfo: NormalizedBotProfile | null;
  memberNames: string[];
  actorLabel: string;
  threadSummary?: GroupThreadSummary | null;
  threadResponders?: Array<{ id: string; name: string; emoji: string | null; color: string }>;
  onOpenThread?: (msg: BotGroupMessage) => void;
  onMentionMember: (name: string) => void;
  onQuoteMessage: (quote: GroupQuoteMeta) => void;
  onInspectTrace: (msg: BotGroupMessage, bot: NormalizedBotProfile | null) => void;
}) {
  const { t } = useI18n();
  const isUser = message.senderType === 'user';
  const meta = parseGroupMessageMeta(message.metadataJson);
  const [reactions, setReactions] = useState<GroupReactionsMap>(() =>
    getGroupMessageReactions(groupId, message.id),
  );

  useEffect(() => {
    setReactions(getGroupMessageReactions(groupId, message.id));
  }, [groupId, message.id]);

  const senderDisplay = isUser ? actorLabel : (botInfo?.name ?? message.senderId);
  const excerpt = message.contentText.replace(/\s+/g, ' ').trim().slice(0, 120);

  const handleToggleReaction = (emoji: string) => {
    const next = toggleGroupMessageReaction(groupId, message.id, emoji, actorLabel);
    setReactions(next);
  };

  const reactionEntries = Object.entries(reactions).filter(([, list]) => Array.isArray(list) && list.length > 0);

  return (
    <div
      data-testid={`group-msg-${message.id}`}
      className={`group flex ${isUser ? 'justify-end' : 'items-start gap-2.5'}`}
    >
      {!isUser && (
        <button
          type="button"
          data-testid="group-msg-author-mention"
          onClick={() => botInfo && onMentionMember(botInfo.name)}
          title={botInfo ? t('companionUx.group.clickToMention', { name: botInfo.name }) : undefined}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-xs font-semibold transition-transform hover:scale-105"
        >
          <CompanionAvatar emoji={botInfo?.avatar.emoji} color={botInfo?.avatar.color} name={senderDisplay} />
        </button>
      )}

      <div className={`min-w-0 ${isUser ? 'flex max-w-[85%] flex-col items-end' : 'flex-1'}`}>
        <div
          className={`rounded-2xl px-3.5 py-2 text-xs ${isUser ? 'border' : 'w-full'}`}
          style={{
            backgroundColor: isUser ? 'var(--mo-bg-elevated)' : 'transparent',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          {!isUser && (
            <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => botInfo && onMentionMember(botInfo.name)}
                className="cursor-pointer font-semibold hover:underline"
                title={botInfo ? t('companionUx.group.clickToMention', { name: botInfo.name }) : undefined}
              >
                {senderDisplay}
              </button>
              {meta.engine && (
                <span
                  className="rounded-full px-1.5 py-px font-mono text-[10px]"
                  style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
                >
                  {meta.engine}
                </span>
              )}
              {typeof meta.durationMs === 'number' && (
                <span className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {meta.durationMs >= 1000 ? `${(meta.durationMs / 1000).toFixed(1)}s` : `${meta.durationMs}ms`}
                </span>
              )}
              {typeof meta.toolCount === 'number' && meta.toolCount > 0 && (
                <span
                  className="rounded-full border px-1.5 py-px font-mono text-[9.5px]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  {t('bots.groups.liveToolsDone', { count: meta.toolCount })}
                </span>
              )}
              {meta.stopped && (
                <span
                  data-testid="group-msg-stopped-badge"
                  className="rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 py-px text-[9.5px] font-medium text-amber-600 dark:text-amber-400"
                >
                  {t('stream.stoppedBadge')}
                </span>
              )}
            </div>
          )}

          {meta.quote && (
            <div
              data-testid="group-msg-quote-card"
              className="mb-1.5 rounded-lg border-l-2 px-2.5 py-1 text-[10px]"
              style={{
                borderColor: 'var(--mo-accent-primary)',
                backgroundColor: 'var(--mo-bg-surface)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <span className="font-semibold">{meta.quote.senderName}: </span>
              <span className="line-clamp-2">{meta.quote.excerpt}</span>
            </div>
          )}

          {isUser ? (
            <div className="whitespace-pre-wrap leading-relaxed">
              {renderLayeredText(message.contentText, memberNames)}
            </div>
          ) : (
            <RichAnswerCard content={message.contentText} />
          )}
        </div>

        {/* Reaction pills + hover roster tooltip */}
        {reactionEntries.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1 px-1">
            {reactionEntries.map(([emoji, actors]) => {
              const reactedByMe = actors.includes(actorLabel);
              return (
                <button
                  key={emoji}
                  type="button"
                  data-testid="group-reaction-pill"
                  onClick={() => handleToggleReaction(emoji)}
                  title={`${emoji} ${actors.join(', ')}`}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]"
                  style={{
                    backgroundColor: reactedByMe ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                    borderColor: reactedByMe ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <span>{emoji}</span>
                  <span className="font-mono">{actors.length}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Thread preview pill */}
        {threadSummary && threadSummary.replyCount > 0 && onOpenThread && (
          <button
            type="button"
            data-testid={`group-thread-preview-${message.id}`}
            onClick={() => onOpenThread(message)}
            className="mo-hover mt-1.5 inline-flex max-w-full cursor-pointer items-center gap-2 rounded-full border px-2.5 py-1 text-[11px]"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {threadResponders && threadResponders.length > 0 && (
              <span className="flex shrink-0 items-center -space-x-1">
                {threadResponders.slice(-3).map((r) => (
                  <span key={r.id} className="inline-flex h-4 w-4 overflow-hidden rounded-full ring-1 ring-[var(--mo-bg-surface)]">
                    <CompanionAvatar emoji={r.emoji} color={r.color} name={r.name} />
                  </span>
                ))}
              </span>
            )}
            <span className="shrink-0 font-semibold" style={{ color: 'var(--mo-accent-primary)' }}>
              {t('groupThread.replyCount', { count: threadSummary.replyCount })}
            </span>
            <span className="min-w-0 truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {threadSummary.latestExcerpt}
            </span>
          </button>
        )}

        {/* Lightweight inline actions (quote / react / thread / execution trace) */}
        <div className="mt-1 flex flex-wrap items-center gap-1 px-1 opacity-80 transition-opacity group-hover:opacity-100">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              data-testid={`group-react-btn-${emoji}`}
              onClick={() => handleToggleReaction(emoji)}
              className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[11px]"
              title={t('companionUx.group.reactTooltip', { emoji })}
            >
              {emoji}
            </button>
          ))}
          {onOpenThread && (
            <button
              type="button"
              data-testid="group-msg-thread-btn"
              onClick={() => onOpenThread(message)}
              className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded-full px-1.5 text-[10px]"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <MessageSquare className="h-3 w-3" />
              <span>{t('groupThread.replyBtn')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="group-msg-quote-btn"
            onClick={() =>
              onQuoteMessage({
                messageId: message.id,
                senderName: senderDisplay,
                senderId: message.senderId,
                senderType: isUser ? 'user' : 'bot',
                excerpt,
              })
            }
            className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded-full px-1.5 text-[10px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <MessageSquareQuote className="h-3 w-3" />
            <span>{t('companionUx.group.quoteBtn')}</span>
          </button>
          {!isUser && (
            <button
              type="button"
              data-testid="group-msg-trace-btn"
              onClick={() => onInspectTrace(message, botInfo)}
              className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded-full px-1.5 text-[10px]"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <Activity className="h-3 w-3" />
              <span>{t('companionUx.group.traceBtn')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
