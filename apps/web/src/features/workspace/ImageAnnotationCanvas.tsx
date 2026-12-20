import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Loader2,
  Paperclip,
  Pen,
  Redo2,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  ANNOTATION_COLORS,
  buildArrowHeadPoints,
  buildSvgPathFromPoints,
  normalizePoint,
  type AnnotationPoint,
  type AnnotationStroke,
  type AnnotationTool,
} from './imageAnnotation';

function renderSvgStroke(stroke: AnnotationStroke, width: number, height: number) {
  if (stroke.points.length === 0) return null;
  const strokePx = Math.max(2, (stroke.width * Math.max(width, height)) / 420);

  if (stroke.tool === 'pen') {
    const d = buildSvgPathFromPoints(stroke.points, width, height);
    return (
      <path
        key={stroke.id}
        d={d}
        fill="none"
        stroke={stroke.color}
        strokeWidth={strokePx}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }
  if (stroke.tool === 'rect' && stroke.points.length >= 2) {
    const a = stroke.points[0];
    const b = stroke.points[stroke.points.length - 1];
    return (
      <rect
        key={stroke.id}
        x={Math.min(a.x, b.x) * width}
        y={Math.min(a.y, b.y) * height}
        width={Math.abs(b.x - a.x) * width}
        height={Math.abs(b.y - a.y) * height}
        fill="none"
        stroke={stroke.color}
        strokeWidth={strokePx}
        strokeLinejoin="round"
      />
    );
  }
  if (stroke.tool === 'arrow' && stroke.points.length >= 2) {
    const start = { x: stroke.points[0].x * width, y: stroke.points[0].y * height };
    const end = {
      x: stroke.points[stroke.points.length - 1].x * width,
      y: stroke.points[stroke.points.length - 1].y * height,
    };
    const [p1, p2] = buildArrowHeadPoints(start, end, Math.max(10, strokePx * 4));
    return (
      <g key={stroke.id}>
        <line
          x1={start.x}
          y1={start.y}
          x2={end.x}
          y2={end.y}
          stroke={stroke.color}
          strokeWidth={strokePx}
          strokeLinecap="round"
        />
        <polygon
          points={`${end.x},${end.y} ${p1.x},${p1.y} ${p2.x},${p2.y}`}
          fill={stroke.color}
        />
      </g>
    );
  }
  return null;
}

export function ImageAnnotationCanvas({
  strokes,
  activeStroke,
  onStartStroke,
  onExtendStroke,
  onFinishStroke,
}: {
  strokes: AnnotationStroke[];
  activeStroke: AnnotationStroke | null;
  onStartStroke: (pt: AnnotationPoint) => void;
  onExtendStroke: (pt: AnnotationPoint) => void;
  onFinishStroke: () => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drawingRef = useRef(false);
  const [box, setBox] = useState({ w: 1000, h: 1000 });

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBox({ w: rect.width, h: rect.height });
      }
    };
    sync();
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(sync);
      obs.observe(el);
      return () => obs.disconnect();
    }
    return undefined;
  }, []);

  const toPt = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect() ?? { left: 0, top: 0, width: 1, height: 1 };
    return normalizePoint(e.clientX, e.clientY, rect);
  };

  return (
    <svg
      ref={svgRef}
      data-testid="image-annotation-svg"
      viewBox={`0 0 ${box.w} ${box.h}`}
      className="absolute inset-0 h-full w-full touch-none cursor-crosshair"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        drawingRef.current = true;
        onStartStroke(toPt(e));
      }}
      onPointerMove={(e) => {
        if (!drawingRef.current) return;
        e.stopPropagation();
        onExtendStroke(toPt(e));
      }}
      onPointerUp={(e) => {
        if (!drawingRef.current) return;
        e.stopPropagation();
        drawingRef.current = false;
        onFinishStroke();
      }}
      onPointerCancel={() => {
        drawingRef.current = false;
        onFinishStroke();
      }}
    >
      {strokes.map((s) => renderSvgStroke(s, box.w, box.h))}
      {activeStroke && renderSvgStroke(activeStroke, box.w, box.h)}
    </svg>
  );
}

export function AnnotationToolbar({
  tool,
  onToolChange,
  color,
  onColorChange,
  canUndo,
  canRedo,
  hasStrokes,
  busy,
  onUndo,
  onRedo,
  onClear,
  onAttachAnnotated,
}: {
  tool: AnnotationTool;
  onToolChange: (t: AnnotationTool) => void;
  color: string;
  onColorChange: (c: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  hasStrokes: boolean;
  busy: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onAttachAnnotated: () => void;
}) {
  const { t } = useI18n();
  const toolItems: Array<{ id: AnnotationTool; icon: typeof Pen; label: string }> = [
    { id: 'pen', icon: Pen, label: t('annotate.toolPen') },
    { id: 'rect', icon: Square, label: t('annotate.toolRect') },
    { id: 'arrow', icon: ArrowUpRight, label: t('annotate.toolArrow') },
  ];

  return (
    <div
      data-testid="annotation-toolbar"
      className="fixed bottom-12 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-full border border-white/15 bg-black/80 px-2.5 py-1.5 text-xs text-white shadow-xl backdrop-blur-sm"
    >
      {toolItems.map(({ id, icon: Icon, label }) => {
        const active = tool === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onToolChange(id)}
            title={label}
            aria-label={label}
            className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors ${
              active ? 'bg-white text-black' : 'hover:bg-white/15 text-white/85'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}
      <span className="mx-0.5 h-4 w-px bg-white/20" />
      <div className="flex items-center gap-1">
        {ANNOTATION_COLORS.map((swatch) => (
          <button
            key={swatch}
            type="button"
            onClick={() => onColorChange(swatch)}
            aria-label={`Color ${swatch}`}
            className={`h-4 w-4 cursor-pointer rounded-full border transition-transform ${
              color === swatch ? 'scale-125 border-white ring-1 ring-white/70' : 'border-white/30'
            }`}
            style={{ backgroundColor: swatch }}
          />
        ))}
      </div>
      <span className="mx-0.5 h-4 w-px bg-white/20" />
      <button
        type="button"
        onClick={onUndo}
        disabled={!canUndo}
        title={t('annotate.undo')}
        aria-label={t('annotate.undo')}
        className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-35"
      >
        <Undo2 className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onRedo}
        disabled={!canRedo}
        title={t('annotate.redo')}
        aria-label={t('annotate.redo')}
        className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-35"
      >
        <Redo2 className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onClear}
        disabled={!hasStrokes}
        title={t('annotate.clear')}
        aria-label={t('annotate.clear')}
        className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-35"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
      <span className="mx-0.5 h-4 w-px bg-white/20" />
      <button
        type="button"
        data-testid="annotation-attach-btn"
        disabled={!hasStrokes || busy}
        onClick={onAttachAnnotated}
        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-blue-500 px-3 text-[11px] font-medium text-white hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-45"
      >
        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Paperclip className="h-3 w-3" />}
        <span>{busy ? t('annotate.attaching') : t('annotate.attachBtn')}</span>
      </button>
    </div>
  );
}
