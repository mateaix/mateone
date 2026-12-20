import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useI18n } from '../../i18n';

export interface ImageLightboxModalProps {
  src: string | null;
  alt: string;
  onClose: () => void;
}

export function ImageLightboxModal({ src, alt, onClose }: ImageLightboxModalProps) {
  const { t } = useI18n();

  useEffect(() => {
    if (!src) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [src, onClose]);

  if (!src) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('composer.imagePreviewTitle')}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-6 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close preview"
        className="fixed right-5 top-5 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80"
      >
        <X className="h-5 w-5" />
      </button>
      <div className="flex max-h-[88vh] max-w-[90vw] flex-col items-center gap-2">
        <img
          src={src}
          alt={alt}
          className="max-h-[82vh] max-w-[90vw] rounded-xl border border-white/15 object-contain shadow-2xl"
        />
        <div className="max-w-full truncate rounded-full bg-black/55 px-3 py-1 font-mono text-xs text-white/90">
          {alt}
        </div>
      </div>
    </div>,
    document.body,
  );
}
