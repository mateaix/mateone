import { useEffect, useState } from 'react';
import { Archive, Loader2, Trash2 } from 'lucide-react';
import { UiModal } from '../../components/ui';
import { useI18n } from '../../i18n';

export interface SchedulerDeleteModalProps {
  open: boolean;
  scheduleName: string;
  runCount: number;
  deleting?: boolean;
  onClose: () => void;
  onConfirm: (keepRuns: boolean) => void | Promise<void>;
}

export function SchedulerDeleteModal({
  open,
  scheduleName,
  runCount,
  deleting = false,
  onClose,
  onConfirm,
}: SchedulerDeleteModalProps) {
  const { t } = useI18n();
  const [keepRuns, setKeepRuns] = useState(true);

  useEffect(() => {
    if (open) setKeepRuns(true);
  }, [open, scheduleName]);

  const options: Array<{
    keep: boolean;
    icon: typeof Archive;
    title: string;
    desc: string;
    badge?: string;
    testId: string;
  }> = [
    {
      keep: true,
      icon: Archive,
      title: t('scheduler.deleteModal.keepTitle'),
      desc: t('scheduler.deleteModal.keepDesc'),
      badge: t('scheduler.deleteModal.recommended'),
      testId: 'scheduler-delete-option-keep',
    },
    {
      keep: false,
      icon: Trash2,
      title: t('scheduler.deleteModal.purgeTitle'),
      desc: t('scheduler.deleteModal.purgeDesc'),
      testId: 'scheduler-delete-option-purge',
    },
  ];

  return (
    <UiModal
      open={open}
      onClose={deleting ? () => undefined : onClose}
      title={t('scheduler.deleteModal.title')}
      subtitle={t('scheduler.deleteModal.subtitle', { name: scheduleName, count: runCount })}
      size="md"
    >
      <div className="space-y-4" data-testid="scheduler-delete-modal">
        <div className="space-y-2">
          {options.map((opt) => {
            const Icon = opt.icon;
            const selected = keepRuns === opt.keep;
            return (
              <button
                key={opt.testId}
                type="button"
                data-testid={opt.testId}
                onClick={() => setKeepRuns(opt.keep)}
                className="flex w-full cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-left transition-colors"
                style={{
                  backgroundColor: selected ? 'var(--mo-bg-surface)' : 'var(--mo-composer-bg)',
                  borderColor: selected
                    ? opt.keep
                      ? 'var(--mo-accent-primary)'
                      : 'rgb(239 68 68 / 0.65)'
                    : 'var(--mo-border-default)',
                }}
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    opt.keep
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                      : 'bg-red-500/15 text-red-600 dark:text-red-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                      {opt.title}
                    </span>
                    {opt.badge && (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        {opt.badge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                    {opt.desc}
                  </p>
                </div>
                <span
                  className="mt-1 h-4 w-4 shrink-0 rounded-full border-2"
                  style={{
                    borderColor: selected
                      ? opt.keep
                        ? 'var(--mo-accent-primary)'
                        : 'rgb(239 68 68)'
                      : 'var(--mo-border-default)',
                    backgroundColor: selected
                      ? opt.keep
                        ? 'var(--mo-accent-primary)'
                        : 'rgb(239 68 68)'
                      : 'transparent',
                  }}
                />
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="mo-hover inline-flex h-8 cursor-pointer items-center rounded-full border px-3.5 text-xs font-medium disabled:opacity-50"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            data-testid="scheduler-delete-confirm"
            disabled={deleting}
            onClick={() => void onConfirm(keepRuns)}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50 ${
              keepRuns ? 'bg-zinc-900 dark:bg-zinc-100 dark:text-zinc-900' : 'bg-red-600'
            }`}
          >
            {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {keepRuns ? t('scheduler.deleteModal.confirmKeep') : t('scheduler.deleteModal.confirmPurge')}
            </span>
          </button>
        </div>
      </div>
    </UiModal>
  );
}
