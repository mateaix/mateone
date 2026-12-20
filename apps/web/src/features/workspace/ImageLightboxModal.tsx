import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useI18n } from '../../i18n';

export interface LightboxImageItem {
  src: string;
  alt: string;
}

export interface ImageLightboxModalProps {
  src?: string | null;
  alt?: string;
  images?: LightboxImageItem[];
  initialIndex?: number;
  onClose: () => void;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const SCALE_STEP = 0.25;

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number(value.toFixed(2))));
}

export function ImageLightboxModal({
  src,
  alt = '',
  images,
  initialIndex = 0,
  onClose,
}: ImageLightboxModalProps) {
  const { t } = useI18n();
  const resolvedImages: LightboxImageItem[] =
    images && images.length > 0 ? images : src ? [{ src, alt }] : [];
  const isOpen = resolvedImages.length > 0;

  const [index, setIndex] = useState(() =>
    Math.min(Math.max(0, initialIndex), Math.max(0, resolvedImages.length - 1)),
  );
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setIndex(Math.min(Math.max(0, initialIndex), Math.max(0, resolvedImages.length - 1)));
    setScale(1);
    setPan({ x: 0, y: 0 });
    setCopied(false);
  }, [isOpen, initialIndex, resolvedImages.length]);

  const resetView = useCallback(() => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const goPrev = useCallback(() => {
    if (resolvedImages.length <= 1) return;
    setIndex((i) => (i - 1 + resolvedImages.length) % resolvedImages.length);
    resetView();
  }, [resolvedImages.length, resetView]);

  const goNext = useCallback(() => {
    if (resolvedImages.length <= 1) return;
    setIndex((i) => (i + 1) % resolvedImages.length);
    resetView();
  }, [resolvedImages.length, resetView]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setScale((s) => clampScale(s + SCALE_STEP));
      } else if (e.key === '-') {
        e.preventDefault();
        setScale((s) => {
          const next = clampScale(s - SCALE_STEP);
          if (next <= 1) setPan({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === '0') {
        e.preventDefault();
        resetView();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, goPrev, goNext, resetView]);

  if (!isOpen) return null;

  const current = resolvedImages[Math.min(index, resolvedImages.length - 1)];

  const handleDownload = () => {
    const link = document.createElement('a');
    link.href = current.src;
    link.download = current.alt || 'image.png';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleCopyImage = async () => {
    try {
      const res = await fetch(current.src);
      const blob = await res.blob();
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const pngBlob =
          blob.type === 'image/png'
            ? blob
            : await new Promise<Blob>((resolve, reject) => {
                const img = new Image();
                img.onload = () => {
                  const canvas = document.createElement('canvas');
                  canvas.width = img.naturalWidth || img.width;
                  canvas.height = img.naturalHeight || img.height;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) return reject(new Error('No 2d context'));
                  ctx.drawImage(img, 0, 0);
                  canvas.toBlob((out) => (out ? resolve(out) : reject(new Error('Blob failed'))), 'image/png');
                };
                img.onerror = () => reject(new Error('Image load failed'));
                img.src = current.src;
              });
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }
    } catch {
      // ignore unsupported clipboard environments
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('composer.imagePreviewTitle')}
      className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/82 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onWheel={(e) => {
        if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 4) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? SCALE_STEP : -SCALE_STEP;
        setScale((s) => {
          const next = clampScale(s + delta);
          if (next <= 1) setPan({ x: 0, y: 0 });
          return next;
        });
      }}
    >
      <div className="fixed left-1/2 top-4 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/15 bg-black/70 px-2 py-1 text-xs text-white/90 shadow-lg backdrop-blur-sm">
        <button
          type="button"
          onClick={() =>
            setScale((s) => {
              const next = clampScale(s - SCALE_STEP);
              if (next <= 1) setPan({ x: 0, y: 0 });
              return next;
            })
          }
          title={t('lightbox.zoomOut')}
          aria-label={t('lightbox.zoomOut')}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hover:bg-white/15"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={resetView}
          title={t('lightbox.resetZoom')}
          aria-label={t('lightbox.resetZoom')}
          className="inline-flex h-7 min-w-[48px] cursor-pointer items-center justify-center rounded-full px-1.5 font-mono text-[11px] hover:bg-white/15"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          onClick={() => setScale((s) => clampScale(s + SCALE_STEP))}
          title={t('lightbox.zoomIn')}
          aria-label={t('lightbox.zoomIn')}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hover:bg-white/15"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <span className="mx-1 h-4 w-px bg-white/20" />
        <button
          type="button"
          onClick={resetView}
          title={t('lightbox.resetZoom')}
          aria-label={t('lightbox.resetZoom')}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hover:bg-white/15"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void handleCopyImage()}
          title={copied ? t('lightbox.copiedImage') : t('lightbox.copyImage')}
          aria-label={copied ? t('lightbox.copiedImage') : t('lightbox.copyImage')}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] hover:bg-white/15"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={handleDownload}
          title={t('lightbox.download')}
          aria-label={t('lightbox.download')}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hover:bg-white/15"
        >
          <Download className="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={onClose}
        aria-label="Close preview"
        className="fixed right-4 top-4 z-10 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/70 text-white transition-colors hover:bg-white/20"
      >
        <X className="h-5 w-5" />
      </button>

      {resolvedImages.length > 1 && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label={t('lightbox.prev')}
            title={t('lightbox.prev')}
            className="fixed left-4 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/65 text-white hover:bg-white/20"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label={t('lightbox.next')}
            title={t('lightbox.next')}
            className="fixed right-4 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/65 text-white hover:bg-white/20"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      <div
        className="flex max-h-[82vh] max-w-[90vw] items-center justify-center overflow-hidden rounded-xl"
        style={{ cursor: scale > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in' }}
        onDoubleClick={() => {
          if (scale > 1) {
            resetView();
          } else {
            setScale(2);
          }
        }}
        onPointerDown={(e) => {
          if (scale <= 1) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          dragOriginRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
        }}
        onPointerMove={(e) => {
          if (!dragOriginRef.current) return;
          const dx = e.clientX - dragOriginRef.current.x;
          const dy = e.clientY - dragOriginRef.current.y;
          setPan({ x: dragOriginRef.current.px + dx, y: dragOriginRef.current.py + dy });
        }}
        onPointerUp={() => {
          setDragging(false);
          dragOriginRef.current = null;
        }}
        onPointerCancel={() => {
          setDragging(false);
          dragOriginRef.current = null;
        }}
      >
        <img
          src={current.src}
          alt={current.alt}
          draggable={false}
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
            transition: dragging ? 'none' : 'transform 120ms ease-out',
          }}
          className="max-h-[80vh] max-w-[88vw] select-none rounded-xl border border-white/15 object-contain shadow-2xl"
        />
      </div>

      <div className="fixed bottom-4 left-1/2 flex max-w-[85vw] -translate-x-1/2 items-center gap-2 rounded-full bg-black/65 px-3 py-1 font-mono text-xs text-white/90">
        {resolvedImages.length > 1 && (
          <span className="shrink-0 text-white/65">
            {index + 1} / {resolvedImages.length}
          </span>
        )}
        <span className="truncate">{current.alt}</span>
      </div>
    </div>,
    document.body,
  );
}
