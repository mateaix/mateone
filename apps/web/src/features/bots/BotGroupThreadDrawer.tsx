import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, Square, X } from 'lucide-react';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { useI18n } from '../../i18n';
import { CompanionAvatar } from './CompanionAvatar';
import type { BotGroupMessage, NormalizedBotProfile } from './companionTypes';

export interface ThreadLiveSpeaker {
  botId: string;
  name: string;
  emoji: string | null;
  color: string;
  buffer: string;
  engine: string;
}

export function BotGroupThreadDrawer({
  open,
  rootMessage,
  replies,
  memberBots,
  botMap,
  actorLabel,
  liveSpeakers,
  onClose,
  onSendReply,
  onStop,
}: {
  open: boolean;
  rootMessage: BotGroupMessage | null;
  replies: BotGroupMessage[];
  memberBots: NormalizedBotProfile[];
  botMap: Map<string, NormalizedBotProfile>;
  actorLabel: string;
  liveSpeakers: ThreadLiveSpeaker[];
  onClose: () => void;
  onSendReply: (rootMessageId: string, text: string) => Promise<void>;
  onStop: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => textareaRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, replies.length, liveSpeakers.length]);

  if (!open || !rootMessage) return null;

  const rootBot = rootMessage.senderType === 'bot' ? (botMap.get(rootMessage.senderId) ?? null) : null;
  const rootAuthor = rootMessage.senderType === 'user' ? actorLabel : (rootBot?.name ?? rootMessage.senderId);

  const handleSubmit = async () => {
    const clean = draft.trim();
    if (!clean || liveSpeakers.length > 0) return;
    setDraft('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    await onSendReply(rootMessage.id, clean);
  };

  return (
    <div
      data-testid="group-thread-drawer"
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l shadow-2xl"
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-border-default)',
        color: 'var(--mo-fg-primary)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-4 py-3"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold">
          <MessageSquare className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
          <span>{t('groupThread.title')}</span>
          <span
            className="rounded-full px-1.5 py-0.5 font-mono text-[10px]"
            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' }}
          >
            {replies.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.cancel')}
          className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
        {/* Root message */}
        <div
          className="rounded-xl border p-3"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div className="mb-1.5 flex items-center gap-2">
            {rootBot ? (
              <div className="h-6 w-6 shrink-0">
                <CompanionAvatar emoji={rootBot.avatar.emoji} color={rootBot.avatar.color} name={rootAuthor} />
              </div>
            ) : null}
            <span className="font-semibold">{rootAuthor}</span>
            <span className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {new Date(rootMessage.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
          <RichAnswerCard content={rootMessage.contentText} />
        </div>

        <div className="flex items-center gap-2 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
          <div className="h-px flex-1" style={{ backgroundColor: 'var(--mo-border-default)' }} />
          <span>{t('groupThread.repliesDivider', { count: replies.length })}</span>
          <div className="h-px flex-1" style={{ backgroundColor: 'var(--mo-border-default)' }} />
        </div>

        {replies.length === 0 && liveSpeakers.length === 0 && (
          <div className="py-8 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('groupThread.empty')}
          </div>
        )}

        {replies.map((reply) => {
          const isUser = reply.senderType === 'user';
          const bot = isUser ? null : (botMap.get(reply.senderId) ?? null);
          const author = isUser ? actorLabel : (bot?.name ?? reply.senderId);
          return (
            <div key={reply.id} className={`flex ${isUser ? 'justify-end' : 'items-start gap-2'}`}>
              {!isUser && (
                <div className="h-6 w-6 shrink-0">
                  <CompanionAvatar emoji={bot?.avatar.emoji} color={bot?.avatar.color} name={author} />
                </div>
              )}
              <div
                className={`min-w-0 rounded-xl px-3 py-2 ${isUser ? 'max-w-[85%] border' : 'flex-1'}`}
                style={{
                  backgroundColor: isUser ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                {!isUser && <div className="mb-1 text-[10.5px] font-semibold">{author}</div>}
                {isUser ? (
                  <div className="whitespace-pre-wrap leading-relaxed">{reply.contentText}</div>
                ) : (
                  <RichAnswerCard content={reply.contentText} />
                )}
              </div>
            </div>
          );
        })}

        {liveSpeakers.map((sp) => (
          <div key={sp.botId} className="flex items-start gap-2">
            <div className="h-6 w-6 shrink-0">
              <CompanionAvatar emoji={sp.emoji} color={sp.color} name={sp.name} />
            </div>
            <div className="min-w-0 flex-1 rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--mo-bg-canvas)' }}>
              <div className="mb-1 flex items-center gap-1.5 text-[10.5px]">
                <span className="font-semibold">{sp.name}</span>
                <span className="animate-pulse" style={{ color: 'var(--mo-fg-muted)' }}>
                  {sp.engine} · {t('bots.groups.thinking')}
                </span>
              </div>
              {sp.buffer ? <RichAnswerCard content={sp.buffer} isStreaming /> : null}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="border-t p-3" style={{ borderColor: 'var(--mo-border-default)' }}>
        <div className="mb-1.5 flex flex-wrap gap-1">
          {memberBots.map((mb) => (
            <button
              key={mb.id}
              type="button"
              onClick={() => {
                setDraft((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}@${mb.name} `);
                textareaRef.current?.focus();
              }}
              className="mo-hover cursor-pointer rounded-full border px-2 py-0.5 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              @{mb.name}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(120, e.target.scrollHeight)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={t('groupThread.placeholder')}
            className="max-h-32 min-h-[34px] flex-1 resize-none rounded-xl border bg-transparent px-3 py-1.5 text-xs outline-none"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-canvas)',
            }}
          />
          {liveSpeakers.length > 0 ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              aria-label={t('common.stop')}
            >
              <Square className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={!draft.trim()}
              onClick={() => void handleSubmit()}
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full disabled:opacity-40"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              aria-label={t('common.send')}
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
