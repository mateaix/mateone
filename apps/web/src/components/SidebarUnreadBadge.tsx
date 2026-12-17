import { AlertCircle, Check, CheckCheck, Clock } from 'lucide-react';
import type { I18nParams } from '../i18n';
import type { SessionUnreadReason } from './sidebarUnread';

type TranslateFn = (key: string, params?: I18nParams) => string;

const DOT_TONE_CLASS: Record<SessionUnreadReason, string> = {
  completed: 'bg-emerald-500',
  awaiting: 'bg-amber-500 animate-pulse',
  error: 'bg-red-500',
  manual: 'bg-blue-500',
};

const TAG_TONE_CLASS: Record<SessionUnreadReason, string> = {
  completed: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  awaiting: 'border-amber-500/35 bg-amber-500/12 text-amber-600 dark:text-amber-400',
  error: 'border-red-500/35 bg-red-500/12 text-red-600 dark:text-red-400',
  manual: 'border-blue-500/35 bg-blue-500/12 text-blue-600 dark:text-blue-400',
};

const TAG_LABEL_KEY: Record<SessionUnreadReason, string> = {
  completed: 'sidebar.badgeCompleted',
  awaiting: 'sidebar.badgeAwaiting',
  error: 'sidebar.badgeError',
  manual: 'sidebar.badgeUnread',
};

const TAG_TITLE_KEY: Record<SessionUnreadReason, string> = {
  completed: 'sidebar.completedUnreadTitle',
  awaiting: 'sidebar.awaitingUnreadTitle',
  error: 'sidebar.errorUnreadTitle',
  manual: 'sidebar.unread',
};

export function SidebarUnreadStatusIcon({
  sid,
  reason,
  t,
}: {
  sid: string;
  reason: SessionUnreadReason;
  t: TranslateFn;
}) {
  return (
    <span
      data-testid={`sidebar-unread-dot-${sid}`}
      data-unread-reason={reason}
      className={`h-2 w-2 rounded-full ${DOT_TONE_CLASS[reason]}`}
      title={t(TAG_TITLE_KEY[reason])}
    />
  );
}

export function SidebarUnreadTag({
  sid,
  reason,
  t,
  compact = false,
}: {
  sid: string;
  reason: SessionUnreadReason;
  t: TranslateFn;
  compact?: boolean;
}) {
  return (
    <span
      data-testid={`sidebar-unread-badge-${sid}`}
      data-unread-reason={reason}
      title={t(TAG_TITLE_KEY[reason])}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border font-medium whitespace-nowrap ${
        compact ? 'px-1.5 py-0 text-[9px] leading-4' : 'px-1.5 py-0.5 text-[10px] leading-none'
      } ${TAG_TONE_CLASS[reason]}`}
    >
      {reason === 'completed' ? (
        <Check className="h-2.5 w-2.5 shrink-0" />
      ) : reason === 'awaiting' ? (
        <Clock className="h-2.5 w-2.5 shrink-0" />
      ) : reason === 'error' ? (
        <AlertCircle className="h-2.5 w-2.5 shrink-0" />
      ) : null}
      <span>{t(TAG_LABEL_KEY[reason])}</span>
    </span>
  );
}

export function SidebarUnreadHeaderControls({
  unreadCount,
  unreadOnly,
  highestTone,
  onToggleUnreadOnly,
  onMarkAllRead,
  t,
}: {
  unreadCount: number;
  unreadOnly: boolean;
  highestTone: SessionUnreadReason;
  onToggleUnreadOnly: () => void;
  onMarkAllRead: () => void;
  t: TranslateFn;
}) {
  if (unreadCount <= 0) return null;
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        data-testid="sidebar-unread-filter"
        onClick={onToggleUnreadOnly}
        className="mo-hover inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-1.5 text-[10px] font-medium whitespace-nowrap tabular-nums transition-colors"
        style={{
          backgroundColor: unreadOnly ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
          borderColor: unreadOnly ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
          color: unreadOnly ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
        }}
        title={t('sidebar.filterUnread')}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${DOT_TONE_CLASS[highestTone]}`} />
        <span>{t('sidebar.unreadCount', { count: unreadCount })}</span>
      </button>
      <button
        type="button"
        data-testid="sidebar-mark-all-read"
        onClick={onMarkAllRead}
        className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-muted)',
        }}
        title={t('sidebar.markAllRead')}
        aria-label={t('sidebar.markAllRead')}
      >
        <CheckCheck className="h-3 w-3" />
      </button>
    </div>
  );
}
