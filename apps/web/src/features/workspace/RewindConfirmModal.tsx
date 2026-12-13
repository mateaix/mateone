import { UiModal } from '../../components/ui';

export function RewindConfirmModal({
  open,
  removedCount,
  isZh,
  onClose,
  onConfirm,
}: {
  open: boolean;
  removedCount: number;
  isZh: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={isZh ? '回退对话到该轮次？' : 'Rewind Conversation?'}
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex h-8 cursor-pointer items-center rounded-full px-4 text-xs font-medium"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {isZh ? '确认回退并重编' : 'Confirm Rewind'}
          </button>
        </>
      }
    >
      <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
        {isZh
          ? `将移除这条提问及之后的 ${removedCount} 条消息记录，并将原提问恢复到输入框以便修改后重新发送。`
          : `This removes this prompt and the following ${Math.max(0, removedCount - 1)} downstream messages, restoring the prompt into your composer.`}
      </p>
    </UiModal>
  );
}
