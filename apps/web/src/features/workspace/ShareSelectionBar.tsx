import { useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  Download,
  FileDown,
  Image as ImageIcon,
  Loader2,
  Square,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';

export interface ShareSelectionBarProps {
  selectedCount: number;
  totalCount: number;
  allSelected: boolean;
  onToggleSelectAll: () => void;
  onCopyMarkdown: () => void;
  onDownloadMarkdown: () => void;
  onCopyImage: () => Promise<void>;
  onDownloadImage: () => Promise<void>;
  onCancel: () => void;
}

export function ShareSelectionBar({
  selectedCount,
  allSelected,
  onToggleSelectAll,
  onCopyMarkdown,
  onDownloadMarkdown,
  onCopyImage,
  onDownloadImage,
  onCancel,
}: ShareSelectionBarProps) {
  const { t } = useI18n();
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);

  const disabled = selectedCount === 0;

  return (
    <div
      data-testid="share-selection-bar"
      className="mo-popover-panel mb-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-xs shadow-lg"
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-composer-border-focus)',
        color: 'var(--mo-fg-primary)',
      }}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleSelectAll}
          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
        >
          {allSelected ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
          <span>{allSelected ? t('shareSelect.deselectAll') : t('shareSelect.selectAll')}</span>
        </button>
        <span className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
          {t('shareSelect.selectedCount', { count: selectedCount })}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            onCopyMarkdown();
            setCopiedMd(true);
            setTimeout(() => setCopiedMd(false), 1500);
          }}
          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
        >
          {copiedMd ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          <span>{copiedMd ? t('chat.copied') : t('shareSelect.copyMd')}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onDownloadMarkdown}
          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
        >
          <FileDown className="h-3 w-3" />
          <span>{t('shareSelect.downloadMd')}</span>
        </button>

        <button
          type="button"
          disabled={disabled || imgBusy}
          onClick={() => {
            setImgBusy(true);
            void onCopyImage()
              .then(() => {
                setCopiedImg(true);
                setTimeout(() => setCopiedImg(false), 1600);
              })
              .finally(() => setImgBusy(false));
          }}
          className="mo-send-btn inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
        >
          {imgBusy ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : copiedImg ? (
            <Check className="h-3 w-3" />
          ) : (
            <ImageIcon className="h-3 w-3" />
          )}
          <span>{copiedImg ? t('shareSelect.imageCopied') : t('shareSelect.copyImage')}</span>
        </button>

        <button
          type="button"
          disabled={disabled || imgBusy}
          onClick={() => {
            setImgBusy(true);
            void onDownloadImage().finally(() => setImgBusy(false));
          }}
          className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          title={t('shareSelect.downloadImage')}
          aria-label={t('shareSelect.downloadImage')}
        >
          <Download className="h-3 w-3" />
        </button>

        <button
          type="button"
          onClick={onCancel}
          aria-label={t('common.cancel')}
          className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
