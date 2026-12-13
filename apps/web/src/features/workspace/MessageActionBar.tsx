import { useState } from 'react';
import { Check, Copy, GitBranch, History, Link2, Pencil, Quote, RotateCcw } from 'lucide-react';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';

export function MessageActionBar({
  role,
  copyText,
  createdAt,
  badge,
  revealOnHover = false,
  onQuote,
  onEdit,
  onRegenerate,
  onShareLink,
  onFork,
  onRewind,
}: {
  role: 'user' | 'assistant';
  copyText: string;
  createdAt?: number;
  badge?: {
    live: boolean;
    engine: string;
    inputTokens?: number;
    outputTokens?: number;
  } | null;
  revealOnHover?: boolean;
  onQuote: (text: string) => void;
  onEdit?: (text: string) => void;
  onRegenerate?: () => void;
  onShareLink?: () => Promise<void>;
  onFork?: () => void;
  onRewind?: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  const handleCopy = () => {
    void copyTextToClipboard(copyText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleShare = async () => {
    if (!onShareLink) return;
    await onShareLink();
    setShared(true);
    setTimeout(() => setShared(false), 1800);
  };

  const timeLabel = createdAt
    ? new Date(createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <div
      className={`flex flex-wrap items-center gap-1 pt-1 text-[11px] transition-opacity ${
        role === 'user' ? 'justify-end' : 'justify-start'
      } ${revealOnHover ? 'opacity-0 group-hover:opacity-100 focus-within:opacity-100' : ''}`}
      style={{ color: 'var(--mo-fg-muted)' }}
    >
      <button
        type="button"
        onClick={handleCopy}
        className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5"
        title={t('chat.copy')}
      >
          {copied ? (
            <Check className="h-3 w-3" style={{ color: 'var(--mo-fg-primary)' }} />
          ) : (
            <Copy className="h-3 w-3" />
          )}
        <span>{copied ? t('chat.copied') : t('chat.copy')}</span>
      </button>

      <button
        type="button"
        onClick={() => onQuote(copyText)}
        className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5"
        title={t('chat.quote')}
      >
        <Quote className="h-3 w-3" />
        <span>{t('chat.quote')}</span>
      </button>

      {role === 'user' && onEdit && (
        <button
          type="button"
          onClick={() => onEdit(copyText)}
          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5"
          title={t('chat.edit')}
        >
          <Pencil className="h-3 w-3" />
          <span>{t('chat.edit')}</span>
        </button>
      )}

      {role === 'assistant' && onRegenerate && (
        <button
          type="button"
          onClick={onRegenerate}
          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5"
          title={t('chat.regenerate')}
        >
          <RotateCcw className="h-3 w-3" />
          <span>{t('chat.regenerate')}</span>
        </button>
      )}

      {role === 'assistant' && onShareLink && (
        <button
          type="button"
          onClick={() => void handleShare()}
          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5"
          title={t('chat.shareLink')}
        >
          {shared ? (
            <Check className="h-3 w-3" style={{ color: 'var(--mo-fg-primary)' }} />
          ) : (
            <Link2 className="h-3 w-3" />
          )}
          <span>{shared ? t('chat.linkCopied') : t('chat.shareLink')}</span>
        </button>
      )}

      {onFork && (
        <button
          type="button"
          onClick={onFork}
          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5"
          title={isZh ? '从此处分支新会话' : 'Fork session from here'}
        >
          <GitBranch className="h-3 w-3" />
          <span>{isZh ? '分支' : 'Fork'}</span>
        </button>
      )}

      {role === 'user' && onRewind && (
        <button
          type="button"
          onClick={onRewind}
          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5"
          title={isZh ? '回退到这条消息并重新编辑' : 'Rewind conversation to this turn'}
        >
          <History className="h-3 w-3" />
          <span>{isZh ? '回退' : 'Rewind'}</span>
        </button>
      )}

      {badge && (
        <span
          className="inline-flex h-5 items-center gap-1.5 rounded-full px-2 text-[10px] font-medium"
          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor: badge.live ? 'var(--mo-fg-secondary)' : 'var(--mo-fg-muted)',
            }}
          />
          {badge.live ? t('workspace.liveBadge') : t('workspace.fallbackBadge')} · {badge.engine}
          {((badge.inputTokens ?? 0) + (badge.outputTokens ?? 0)) > 0 && (
            <span className="font-mono opacity-80">
              · {((badge.inputTokens ?? 0) + (badge.outputTokens ?? 0)).toLocaleString()} tok
            </span>
          )}
        </span>
      )}

      {timeLabel && <span className="px-1 text-[10px] opacity-75">{timeLabel}</span>}
    </div>
  );
}
