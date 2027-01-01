import type { RefObject } from 'react';
import {
  Archive,
  Check,
  CircleDot,
  Clock,
  Link2,
  MailOpen,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../i18n';

export interface SidebarTaskMenuTarget {
  id: string;
  title: string;
  status: string;
}

export function SidebarTaskMenu({
  menuRef,
  target,
  x,
  y,
  isPinned,
  isUnread,
  copiedShare,
  onTogglePin,
  onToggleUnread,
  onSnooze,
  onRename,
  onCopyShare,
  onArchiveToggle,
  onDelete,
  onClose,
}: {
  menuRef: RefObject<HTMLDivElement | null>;
  target: SidebarTaskMenuTarget;
  x: number;
  y: number;
  isPinned: boolean;
  isUnread: boolean;
  copiedShare: boolean;
  onTogglePin: () => void;
  onToggleUnread: () => void;
  onSnooze: () => void;
  onRename: () => void;
  onCopyShare: () => void;
  onArchiveToggle: (isArchived: boolean) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const isArchived = target.status === 'archived';
  const left = typeof window !== 'undefined' ? Math.max(8, Math.min(x, window.innerWidth - 196)) : x;
  const top = typeof window !== 'undefined' ? Math.max(8, Math.min(y, window.innerHeight - 250)) : y;

  return (
    <div
      ref={menuRef}
      role="menu"
      className="mo-popover-panel fixed z-[75] w-44 rounded-2xl p-1 text-xs"
      style={{ left: `${left}px`, top: `${top}px`, color: 'var(--mo-fg-primary)' }}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={isPinned}
        onClick={() => {
          onTogglePin();
          onClose();
        }}
        className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
      >
        {isPinned ? <PinOff className="h-3.5 w-3.5 opacity-75" /> : <Pin className="h-3.5 w-3.5 opacity-75" />}
        <span>{isPinned ? t('sidebar.unpin') : t('sidebar.pinTask')}</span>
      </button>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={isUnread}
        data-testid="task-menu-toggle-unread"
        onClick={() => {
          onToggleUnread();
          onClose();
        }}
        className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
      >
        {isUnread ? <MailOpen className="h-3.5 w-3.5 opacity-75" /> : <CircleDot className="h-3.5 w-3.5 opacity-75" />}
        <span>{isUnread ? t('sidebar.markAsRead') : t('sidebar.markAsUnread')}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onSnooze();
        }}
        className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
      >
        <Clock className="h-3.5 w-3.5 opacity-75" />
        <span>{t('sidebar.snooze2h')}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onRename();
        }}
        className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
      >
        <Pencil className="h-3.5 w-3.5 opacity-75" />
        <span>{t('sidebar.rename')}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onCopyShare();
        }}
        className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
      >
        {copiedShare ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Link2 className="h-3.5 w-3.5 opacity-75" />}
        <span>{copiedShare ? t('sidebar.linkCopied') : t('sidebar.copyShareLink')}</span>
      </button>
      <div className="my-1 border-t" style={{ borderColor: 'var(--mo-border-default)' }} />
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onArchiveToggle(isArchived);
        }}
        className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
      >
        {isArchived ? <RotateCcw className="h-3.5 w-3.5 opacity-75" /> : <Archive className="h-3.5 w-3.5 opacity-75" />}
        <span>{isArchived ? t('sidebar.restore') : t('sidebar.archiveTask')}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onDelete();
        }}
        className="mo-hover flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left"
        style={{ color: 'var(--mo-status-error)' }}
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span>{t('sidebar.deleteTask')}</span>
      </button>
    </div>
  );
}
