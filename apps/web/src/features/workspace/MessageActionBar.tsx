import { useState } from 'react';
import { Check, Copy, Link2, Pencil, Quote, RotateCcw, Zap } from 'lucide-react';
import { useI18n } from '../../i18n';

export function MessageActionBar({
  role,
  copyText,
  createdAt,
  badge,
  onQuote,
  onEdit,
  onRegenerate,
  onShareLink,
}: {
  role: 'user' | 'assistant';
  copyText: string;
  createdAt?: number;
  badge?: { live: boolean; engine: string } | null;
  onQuote: (text: string) => void;
  onEdit?: (text: string) => void;
  onRegenerate?: () => void;
  onShareLink?: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(copyText);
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
      className={`flex flex-wrap items-center gap-1 pt-1 text-[11px] ${
        role === 'user' ? 'justify-end' : 'justify-start'
      }`}
      style={{ color: 'var(--mo-fg-muted)' }}
    >
      <button
        type="button"
        onClick={handleCopy}
        className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5"
        title={t('chat.copy')}
      >
        {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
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
          {shared ? <Check className="h-3 w-3 text-emerald-500" /> : <Link2 className="h-3 w-3" />}
          <span>{shared ? t('chat.linkCopied') : t('chat.shareLink')}</span>
        </button>
      )}

      {badge && (
        <span
          className={`inline-flex h-5 items-center gap-1 rounded-full px-2 text-[10px] ${
            badge.live ? 'bg-emerald-500/15 text-emerald-500' : 'bg-blue-500/15 text-blue-500'
          }`}
        >
          <Zap className="h-2.5 w-2.5" />
          {badge.live ? t('workspace.liveBadge') : t('workspace.fallbackBadge')} · {badge.engine}
        </span>
      )}

      {timeLabel && <span className="px-1 text-[10px] opacity-75">{timeLabel}</span>}
    </div>
  );
}
