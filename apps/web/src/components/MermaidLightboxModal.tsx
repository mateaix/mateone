import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Code2,
  Copy,
  Download,
  Network,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { copyTextToClipboard } from '../lib/clipboard';

export interface MermaidLightboxModalProps {
  svg: string | null;
  source: string;
  title?: string;
  downloadFilename?: string;
  onClose: () => void;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const SCALE_STEP = 0.25;

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number(value.toFixed(2))));
}

export function MermaidLightboxModal({
  svg,
  source,
  title,
  downloadFilename = 'mermaid-diagram.svg',
  onClose,
}: MermaidLightboxModalProps) {
  const { t } = useI18n();
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const svgHostRef = useRef<HTMLDivElement>(null);
  const fitScaleRef = useRef(1);
  const dragOriginRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const isOpen = Boolean(svg);

  const resetView = useCallback(() => {
    setScale(fitScaleRef.current);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    fitScaleRef.current = 1;
    setScale(1);
    setPan({ x: 0, y: 0 });
    setShowSource(false);
    setCopied(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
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
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose, resetView]);

  useEffect(() => {
    if (!isOpen || showSource) return;
    const raf = requestAnimationFrame(() => {
      const stageEl = stageRef.current;
      const svgEl = svgHostRef.current?.querySelector('svg');
      if (!stageEl || !svgEl) return;
      const stageRect = stageEl.getBoundingClientRect();
      const availW = Math.max(120, stageRect.width - 64);
      const availH = Math.max(120, stageRect.height - 64);
      const vb = svgEl.viewBox?.baseVal;
      const svgRect = svgEl.getBoundingClientRect();
      const natW = vb && vb.width > 0 ? vb.width : svgRect.width;
      const natH = vb && vb.height > 0 ? vb.height : svgRect.height;
      if (natW > 0 && natH > 0) {
        const rawFit = Math.min(availW / natW, availH / natH);
        const autoFit = clampScale(Math.min(1.8, Math.max(1, rawFit)));
        fitScaleRef.current = autoFit;
        setScale(autoFit);
        setPan({ x: 0, y: 0 });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [isOpen, showSource, svg]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!isOpen || !el) return;
    const onWheel = (e: WheelEvent) => {
      if (showSource || (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 4)) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? SCALE_STEP : -SCALE_STEP;
      setScale((s) => {
        const next = clampScale(s + delta);
        if (next <= 1) setPan({ x: 0, y: 0 });
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [isOpen, showSource]);

  if (!isOpen || !svg) return null;

  const handleCopySource = () => {
    void copyTextToClipboard(source);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownloadSvg = () => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = downloadFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={title ?? t('lightbox.mermaidTitle')}
      className="fixed inset-0 z-[70] flex flex-col bg-black/82 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mb-3 flex shrink-0 items-center justify-between gap-2 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 text-xs text-white/90">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Network className="h-3.5 w-3.5" />
          <span>{title ?? t('lightbox.mermaidTitle')}</span>
        </span>
        <div className="flex items-center gap-1">
          {!showSource && (
            <>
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
                className="inline-flex h-7 min-w-[46px] cursor-pointer items-center justify-center rounded-full px-1 font-mono text-[11px] hover:bg-white/15"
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
              <button
                type="button"
                onClick={resetView}
                title={t('lightbox.resetZoom')}
                aria-label={t('lightbox.resetZoom')}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hover:bg-white/15"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <span className="mx-1 h-4 w-px bg-white/20" />
            </>
          )}
          <button
            type="button"
            onClick={() => setShowSource((v) => !v)}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] hover:bg-white/15"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>{showSource ? t('richCard.diagramView') : t('richCard.sourceView')}</span>
          </button>
          <button
            type="button"
            onClick={handleCopySource}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] hover:bg-white/15"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? t('chat.copied') : t('chat.copy')}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            title={t('richCard.downloadSvg')}
            aria-label={t('richCard.downloadSvg')}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hover:bg-white/15"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hover:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl border border-white/10"
        style={{
          backgroundColor: 'var(--mo-code-bg)',
          cursor: !showSource && scale > 1 ? (dragging ? 'grabbing' : 'grab') : 'default',
        }}
        onPointerDown={(e) => {
          if (showSource || scale <= 1) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          dragOriginRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
        }}
        onPointerMove={(e) => {
          if (!dragOriginRef.current) return;
          setPan({
            x: dragOriginRef.current.px + (e.clientX - dragOriginRef.current.x),
            y: dragOriginRef.current.py + (e.clientY - dragOriginRef.current.y),
          });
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
        {showSource ? (
          <pre className="h-full w-full overflow-auto p-6 font-mono text-xs leading-relaxed text-zinc-200">
            {source}
          </pre>
        ) : (
          <div
            ref={svgHostRef}
            className="max-h-full max-w-full p-6 [&_svg]:max-h-[78vh] [&_svg]:max-w-[88vw]"
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
              transition: dragging ? 'none' : 'transform 120ms ease-out',
            }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
