import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { FolderCheck, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useI18n } from '../../i18n';

export function WorkspaceTrustModal({
  open,
  workspacePath,
  onTrustAndContinue,
  onPlanModeAndContinue,
  onCancel,
}: {
  open: boolean;
  workspacePath: string;
  onTrustAndContinue: () => void;
  onPlanModeAndContinue: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const modalNode = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        data-testid="workspace-trust-modal"
        className="w-full max-w-md overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-500" />
            <h3 className="text-sm font-semibold">{t('workspace.trust.title')}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <p className="leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('workspace.trust.desc')}
          </p>
          <div
            className="rounded-xl border px-3 py-2 font-mono text-[11px] break-all"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {workspacePath}
          </div>
          <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('workspace.trust.hint')}
          </p>
        </div>

        <div
          className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <button
            type="button"
            onClick={onCancel}
            className="mo-hover cursor-pointer rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            data-testid="workspace-trust-plan-btn"
            onClick={onPlanModeAndContinue}
            className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-composer-bg)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{t('workspace.trust.planOnlyBtn')}</span>
          </button>
          <button
            type="button"
            data-testid="workspace-trust-allow-btn"
            onClick={onTrustAndContinue}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <FolderCheck className="h-3.5 w-3.5" />
            <span>{t('workspace.trust.trustBtn')}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
