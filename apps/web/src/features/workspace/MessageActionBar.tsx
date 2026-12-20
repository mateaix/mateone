import { useState, type ReactNode } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  GitBranch,
  History,
  Link2,
  MessageSquarePlus,
  Pencil,
  Quote,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';
import {
  buildUsageTooltipLines,
  formatAbsoluteTimestamp,
  formatModelShort,
  formatTurnCostUsd,
  formatTurnTokensText,
  type UsageBadgeDetails,
} from './usageDisplay';

function ActionIconButton({
  label,
  testId,
  onClick,
  children,
}: {
  label: string;
  testId: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-testid={testId}
      className="mo-action-icon-btn inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
    >
      {children}
      <span role="tooltip" className="mo-action-tooltip">
        {label}
      </span>
    </button>
  );
}

export function MessageActionBar({
  role,
  copyText,
  createdAt,
  badge,
  detectedCliModels,
  revealOnHover = false,
  onQuote,
  onEdit,
  onRegenerate,
  onShareLink,
  onCopyMessageLink,
  speaking = false,
  onToggleReadAloud,
  bookmarked = false,
  onToggleBookmark,
  onFork,
  onRewind,
  onStartThread,
}: {
  role: 'user' | 'assistant';
  copyText: string;
  createdAt?: number;
  badge?: UsageBadgeDetails | null;
  detectedCliModels?: Record<string, string>;
  revealOnHover?: boolean;
  onQuote: (text: string) => void;
  onEdit?: (text: string) => void;
  onRegenerate?: () => void;
  onShareLink?: () => Promise<void>;
  onCopyMessageLink?: () => void;
  speaking?: boolean;
  onToggleReadAloud?: () => void;
  bookmarked?: boolean;
  onToggleBookmark?: () => void;
  onFork?: () => void;
  onRewind?: () => void;
  onStartThread?: () => void;
}) {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  const forkLabel = t('msg.forkSession');
  const rewindLabel = t('msg.rewindHere');
  const threadLabel = t('msg.startThread');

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
  const absoluteTime = createdAt ? formatAbsoluteTimestamp(createdAt, locale) : null;

  const usageMeta = (() => {
    if (role !== 'assistant' || !badge) return null;
    const totalTokens = (badge.inputTokens ?? 0) + (badge.outputTokens ?? 0);
    const costUsd = (badge.costUsdMicros ?? 0) / 1_000_000;
    const shortModel = formatModelShort(badge.model || badge.engine, locale);
    const metaLabel = !badge.live
      ? t('msg.fallbackBadge')
      : costUsd > 0
        ? formatTurnCostUsd(costUsd)
        : totalTokens > 0
          ? formatTurnTokensText(totalTokens)
          : shortModel;
    if (!metaLabel) return null;
    const tooltipLines = buildUsageTooltipLines(badge, locale, detectedCliModels);
    return { metaLabel, tooltipLines };
  })();

  const timeNode = timeLabel && (
    <span
      tabIndex={0}
      data-testid="msg-meta-time"
      data-align={role === 'user' ? 'right' : 'left'}
      className="mo-meta-trigger ml-1.5 inline-flex h-6 cursor-default items-center text-[11px] tabular-nums"
    >
      {timeLabel}
      {absoluteTime && (
        <span role="tooltip" className="mo-usage-tooltip">
          {absoluteTime}
        </span>
      )}
    </span>
  );

  const actionCluster = (
    <div className={`inline-flex items-center gap-0.5 ${role === 'assistant' ? '-ml-1.5' : ''}`}>
      <ActionIconButton
        label={copied ? t('chat.copied') : t('chat.copy')}
        testId="msg-action-copy"
        onClick={handleCopy}
      >
        {copied ? (
          <Check className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-primary)' }} strokeWidth={1.85} />
        ) : (
          <Copy className="h-3.5 w-3.5" strokeWidth={1.85} />
        )}
      </ActionIconButton>

      <ActionIconButton
        label={t('chat.quote')}
        testId="msg-action-quote"
        onClick={() => onQuote(copyText)}
      >
        <Quote className="h-3.5 w-3.5" strokeWidth={1.85} />
      </ActionIconButton>

      {role === 'user' && onEdit && (
        <ActionIconButton
          label={t('chat.edit')}
          testId="msg-action-edit"
          onClick={() => onEdit(copyText)}
        >
          <Pencil className="h-3.5 w-3.5" strokeWidth={1.85} />
        </ActionIconButton>
      )}

      {role === 'assistant' && onRegenerate && (
        <ActionIconButton
          label={t('chat.regenerate')}
          testId="msg-action-regenerate"
          onClick={onRegenerate}
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.85} />
        </ActionIconButton>
      )}

      {role === 'assistant' && onToggleReadAloud && (
        <ActionIconButton
          label={speaking ? t('msg.stopReadAloud') : t('msg.readAloud')}
          testId="msg-action-read-aloud"
          onClick={onToggleReadAloud}
        >
          {speaking ? (
            <VolumeX className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} strokeWidth={1.85} />
          ) : (
            <Volume2 className="h-3.5 w-3.5" strokeWidth={1.85} />
          )}
        </ActionIconButton>
      )}

      {onToggleBookmark && (
        <ActionIconButton
          label={bookmarked ? t('msg.unbookmark') : t('msg.bookmark')}
          testId="msg-action-bookmark"
          onClick={onToggleBookmark}
        >
          {bookmarked ? (
            <BookmarkCheck className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} strokeWidth={1.85} />
          ) : (
            <Bookmark className="h-3.5 w-3.5" strokeWidth={1.85} />
          )}
        </ActionIconButton>
      )}

      {role === 'assistant' && (onShareLink || onCopyMessageLink) && (
        <ActionIconButton
          label={shared ? t('chat.linkCopied') : t('chat.shareLink')}
          testId="msg-action-share"
          onClick={() => {
            if (onCopyMessageLink) {
              onCopyMessageLink();
              setShared(true);
              setTimeout(() => setShared(false), 1800);
              return;
            }
            void handleShare();
          }}
        >
          {shared ? (
            <Check className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-primary)' }} strokeWidth={1.85} />
          ) : (
            <Link2 className="h-3.5 w-3.5" strokeWidth={1.85} />
          )}
        </ActionIconButton>
      )}

      {onFork && (
        <ActionIconButton label={forkLabel} testId="msg-action-fork" onClick={onFork}>
          <GitBranch className="h-3.5 w-3.5" strokeWidth={1.85} />
        </ActionIconButton>
      )}

      {onStartThread && (
        <ActionIconButton label={threadLabel} testId="msg-action-thread" onClick={onStartThread}>
          <MessageSquarePlus className="h-3.5 w-3.5" strokeWidth={1.85} />
        </ActionIconButton>
      )}

      {role === 'user' && onRewind && (
        <ActionIconButton label={rewindLabel} testId="msg-action-rewind" onClick={onRewind}>
          <History className="h-3.5 w-3.5" strokeWidth={1.85} />
        </ActionIconButton>
      )}
    </div>
  );

  return (
    <div
      className={`flex flex-wrap items-center gap-1 pt-1.5 text-[11px] transition-opacity ${
        role === 'user' ? 'justify-end' : 'justify-start'
      } ${revealOnHover ? 'opacity-0 group-hover:opacity-100 focus-within:opacity-100' : ''}`}
      style={{ color: 'var(--mo-fg-muted)' }}
    >
      {role === 'user' ? (
        <>
          {timeNode}
          {actionCluster}
        </>
      ) : (
        <>
          {actionCluster}
          {timeNode}
          {timeNode && usageMeta && (
            <span aria-hidden="true" className="ml-1.5 opacity-45">
              ·
            </span>
          )}
          {usageMeta && (
            <span
              tabIndex={0}
              data-testid="msg-meta-usage"
              data-align="left"
              className="mo-meta-trigger ml-1.5 inline-flex h-6 cursor-default items-center text-[11px] tabular-nums"
            >
              {usageMeta.metaLabel}
              {usageMeta.tooltipLines.length > 0 && (
                <span role="tooltip" className="mo-usage-tooltip">
                  {usageMeta.tooltipLines.join('\n')}
                </span>
              )}
            </span>
          )}
        </>
      )}
    </div>
  );
}
