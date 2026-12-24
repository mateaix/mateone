import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface UiModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'md' | 'lg' | 'xl' | '2xl';
  mobileSheet?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

export function UiModal({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  mobileSheet = false,
  footer,
  children,
}: UiModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const maxWClass =
    size === '2xl'
      ? 'max-w-4xl'
      : size === 'xl'
        ? 'max-w-2xl'
        : size === 'lg'
          ? 'max-w-xl'
          : 'max-w-lg';

  return createPortal(
    <div
      className={
        mobileSheet
          ? 'fixed inset-0 z-50 flex items-end justify-center bg-black/45 px-0 pt-10 pb-0 backdrop-blur-[2px] sm:items-center sm:px-4 sm:py-6'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4 py-6 backdrop-blur-[2px]'
      }
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`mo-popover-panel flex w-full ${maxWClass} flex-col overflow-hidden ${
          mobileSheet
            ? 'max-h-[92vh] rounded-t-2xl rounded-b-none sm:max-h-[85vh] sm:rounded-2xl'
            : 'max-h-[85vh] rounded-2xl'
        }`}
        style={{ color: 'var(--mo-fg-primary)' }}
      >
        {mobileSheet && (
          <div
            className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full opacity-40 sm:hidden"
            style={{ backgroundColor: 'var(--mo-fg-muted)' }}
            aria-hidden="true"
          />
        )}
        <div
          className="flex shrink-0 items-start justify-between gap-3 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg"
            style={{ color: 'var(--mo-fg-muted)' }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div
            className="flex shrink-0 items-center justify-end gap-2 border-t px-5 py-3"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
