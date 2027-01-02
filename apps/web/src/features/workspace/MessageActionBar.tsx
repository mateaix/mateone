import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  GitBranch,
  History,
  Link2,
  MessageSquarePlus,
  MoreHorizontal,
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

export type OverflowActionKind =
  | 'readAloud'
  | 'bookmark'
  | 'share'
  | 'fork'
  | 'thread'
  | 'rewind';

export interface PartitionedMessageActions {
  primary: Array<'copy' | 'quote' | 'edit' | 'regenerate'>;
  overflow: OverflowActionKind[];
  showInlineReadAloud: boolean;
  showInlineBookmark: boolean;
}

export function formatAssistantUsageMetaLabel(params: {
  live: boolean;
  fallbackLabel: string;
  shortModel?: string;
  costUsd: number;
  totalTokens: number;
}): string | null {
  if (!params.live) return params.fallbackLabel;
  const metric =
    params.costUsd > 0
      ? formatTurnCostUsd(params.costUsd)
      : params.totalTokens > 0
        ? formatTurnTokensText(params.totalTokens)
        : '';
  const combined = [params.shortModel?.trim(), metric].filter(Boolean).join(' · ');
  return combined || null;
}

export function partitionMessageActionSlots(params: {
  role: 'user' | 'assistant';
  hasEdit: boolean;
  hasRegenerate: boolean;
  hasReadAloud: boolean;
  hasBookmark: boolean;
  hasShare: boolean;
  hasFork: boolean;
  hasStartThread: boolean;
  hasRewind: boolean;
  speaking: boolean;
  bookmarked: boolean;
}): PartitionedMessageActions {
  const primary: Array<'copy' | 'quote' | 'edit' | 'regenerate'> = ['copy', 'quote'];
  if (params.role === 'user' && params.hasEdit) primary.push('edit');
  if (params.role === 'assistant' && params.hasRegenerate) primary.push('regenerate');

  const overflow: OverflowActionKind[] = [];
  if (params.role === 'assistant' && params.hasReadAloud) overflow.push('readAloud');
  if (params.hasBookmark) overflow.push('bookmark');
  if (params.role === 'assistant' && params.hasShare) overflow.push('share');
  if (params.hasFork) overflow.push('fork');
  if (params.hasStartThread) overflow.push('thread');
  if (params.role === 'user' && params.hasRewind) overflow.push('rewind');

  return {
    primary,
    overflow,
    showInlineReadAloud: Boolean(params.role === 'assistant' && params.speaking && params.hasReadAloud),
    showInlineBookmark: Boolean(params.bookmarked && params.hasBookmark),
  };
}

function ActionIconButton({
  label,
  testId,
  onClick,
  ariaExpanded,
  ariaHasPopup,
  children,
}: {
  label: string;
  testId: string;
  onClick: () => void;
  ariaExpanded?: boolean;
  ariaHasPopup?: 'menu';
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-expanded={ariaExpanded}
      aria-haspopup={ariaHasPopup}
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
  markdownCopyText,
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
  markdownCopyText?: string;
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
  const [moreOpen, setMoreOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(ev.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  const forkLabel = t('msg.forkSession');
  const rewindLabel = t('msg.rewindHere');
  const threadLabel = t('msg.startThread');
  const moreLabel = t('msg.moreActions');

  const slots = partitionMessageActionSlots({
    role,
    hasEdit: Boolean(onEdit),
    hasRegenerate: Boolean(onRegenerate),
    hasReadAloud: Boolean(onToggleReadAloud),
    hasBookmark: Boolean(onToggleBookmark),
    hasShare: Boolean(onShareLink || onCopyMessageLink),
    hasFork: Boolean(onFork),
    hasStartThread: Boolean(onStartThread),
    hasRewind: Boolean(onRewind),
    speaking,
    bookmarked,
  });

  const handleCopy = () => {
    void copyTextToClipboard(markdownCopyText ?? copyText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleShare = async () => {
    if (onCopyMessageLink) {
      onCopyMessageLink();
      setShared(true);
      setTimeout(() => setShared(false), 1800);
      return;
    }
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
    const metaLabel = formatAssistantUsageMetaLabel({
      live: badge.live,
      fallbackLabel: t('msg.fallbackBadge'),
      shortModel,
      costUsd,
      totalTokens,
    });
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

  const renderOverflowItem = (kind: OverflowActionKind) => {
    const closeAndRun = (fn: () => void) => () => {
      setMoreOpen(false);
      fn();
    };
    const itemClass =
      'mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs whitespace-nowrap transition-colors';
    if (kind === 'readAloud' && onToggleReadAloud) {
      return (
        <button
          key={kind}
          type="button"
          role="menuitem"
          data-testid="msg-action-read-aloud"
          onClick={closeAndRun(onToggleReadAloud)}
          className={itemClass}
          style={{ color: speaking ? 'var(--mo-accent-primary)' : 'var(--mo-fg-primary)' }}
        >
          {speaking ? (
            <VolumeX className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
          ) : (
            <Volume2 className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
          )}
          <span>{speaking ? t('msg.stopReadAloud') : t('msg.readAloud')}</span>
        </button>
      );
    }
    if (kind === 'bookmark' && onToggleBookmark) {
      return (
        <button
          key={kind}
          type="button"
          role="menuitem"
          data-testid="msg-action-bookmark"
          onClick={closeAndRun(onToggleBookmark)}
          className={itemClass}
          style={{ color: bookmarked ? 'var(--mo-accent-primary)' : 'var(--mo-fg-primary)' }}
        >
          {bookmarked ? (
            <BookmarkCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
          ) : (
            <Bookmark className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
          )}
          <span>{bookmarked ? t('msg.unbookmark') : t('msg.bookmark')}</span>
        </button>
      );
    }
    if (kind === 'share' && (onShareLink || onCopyMessageLink)) {
      return (
        <button
          key={kind}
          type="button"
          role="menuitem"
          data-testid="msg-action-share"
          onClick={closeAndRun(() => {
            void handleShare();
          })}
          className={itemClass}
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          {shared ? (
            <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
          ) : (
            <Link2 className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
          )}
          <span>{shared ? t('chat.linkCopied') : t('chat.shareLink')}</span>
        </button>
      );
    }
    if (kind === 'fork' && onFork) {
      return (
        <button
          key={kind}
          type="button"
          role="menuitem"
          data-testid="msg-action-fork"
          onClick={closeAndRun(onFork)}
          className={itemClass}
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          <GitBranch className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
          <span>{forkLabel}</span>
        </button>
      );
    }
    if (kind === 'thread' && onStartThread) {
      return (
        <button
          key={kind}
          type="button"
          role="menuitem"
          data-testid="msg-action-thread"
          onClick={closeAndRun(onStartThread)}
          className={itemClass}
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          <MessageSquarePlus className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
          <span>{threadLabel}</span>
        </button>
      );
    }
    if (kind === 'rewind' && onRewind) {
      return (
        <button
          key={kind}
          type="button"
          role="menuitem"
          data-testid="msg-action-rewind"
          onClick={closeAndRun(onRewind)}
          className={itemClass}
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          <History className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
          <span>{rewindLabel}</span>
        </button>
      );
    }
    return null;
  };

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

      {slots.showInlineReadAloud && onToggleReadAloud && (
        <ActionIconButton
          label={t('msg.stopReadAloud')}
          testId="msg-action-read-aloud-active"
          onClick={onToggleReadAloud}
        >
          <VolumeX className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} strokeWidth={1.85} />
        </ActionIconButton>
      )}

      {slots.showInlineBookmark && onToggleBookmark && (
        <ActionIconButton
          label={t('msg.unbookmark')}
          testId="msg-action-bookmark-active"
          onClick={onToggleBookmark}
        >
          <BookmarkCheck className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} strokeWidth={1.85} />
        </ActionIconButton>
      )}

      {slots.overflow.length > 0 && (
        <div ref={menuWrapRef} className="relative inline-flex">
          <ActionIconButton
            label={moreLabel}
            testId="msg-action-more"
            ariaExpanded={moreOpen}
            ariaHasPopup="menu"
            onClick={() => setMoreOpen((v) => !v)}
          >
            <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={1.85} />
          </ActionIconButton>
          {moreOpen && (
            <div
              role="menu"
              data-testid="msg-action-more-menu"
              className={`absolute bottom-full z-30 mb-1.5 min-w-[148px] rounded-xl border p-1 shadow-lg ${
                role === 'user' ? 'right-0' : 'left-0'
              }`}
              style={{
                backgroundColor: 'var(--mo-bg-elevated, var(--mo-composer-bg))',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              {slots.overflow.map((kind) => renderOverflowItem(kind))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      className={`flex flex-wrap items-center gap-1 pt-1.5 text-[11px] transition-opacity ${
        role === 'user' ? 'justify-end' : 'justify-start'
      } ${revealOnHover && !moreOpen ? 'opacity-0 group-hover:opacity-100 focus-within:opacity-100' : 'opacity-100'}`}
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
          {badge?.stopped && (
            <span
              data-testid="msg-stopped-badge"
              className="ml-1.5 inline-flex h-4 items-center rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 text-[10px] font-medium text-amber-600 dark:text-amber-400"
            >
              {t('stream.stoppedBadge')}
            </span>
          )}
          {!badge?.stopped &&
            (badge?.interrupted || badge?.turnEnd?.outcome === 'interrupted') && (
              <span
                data-testid="msg-interrupted-badge"
                className="ml-1.5 inline-flex h-4 items-center rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 text-[10px] font-medium text-amber-600 dark:text-amber-400"
              >
                {locale.startsWith('zh') ? '因中断未完成' : 'Interrupted'}
              </span>
            )}
        </>
      )}
    </div>
  );
}
