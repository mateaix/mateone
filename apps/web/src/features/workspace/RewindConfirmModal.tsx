import { useI18n } from '../../i18n';
import { UiModal } from '../../components/ui';

export function RewindConfirmModal({
  open,
  removedCount,
  onClose,
  onConfirm,
}: {
  open: boolean;
  removedCount: number;
  isZh?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={t('rewind.modalTitle')}
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex h-8 cursor-pointer items-center rounded-full px-4 text-xs font-medium"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {t('rewind.modalConfirm')}
          </button>
        </>
      }
    >
      <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
        {t('rewind.modalBody', {
          count: removedCount,
          following: Math.max(0, removedCount - 1),
        })}
      </p>
    </UiModal>
  );
}
