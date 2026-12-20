export type AnnotationTool = 'pen' | 'rect' | 'arrow';

export interface AnnotationPoint {
  x: number;
  y: number;
}

export interface AnnotationStroke {
  id: string;
  tool: AnnotationTool;
  color: string;
  width: number;
  points: AnnotationPoint[];
}

export const ANNOTATION_COLORS = [
  '#ef4444',
  '#f59e0b',
  '#22c55e',
  '#3b82f6',
  '#ffffff',
] as const;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function normalizePoint(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): AnnotationPoint {
  if (rect.width <= 0 || rect.height <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: clamp01((clientX - rect.left) / rect.width),
    y: clamp01((clientY - rect.top) / rect.height),
  };
}

export function buildArrowHeadPoints(
  from: AnnotationPoint,
  to: AnnotationPoint,
  headLen: number,
): [AnnotationPoint, AnnotationPoint] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) {
    return [to, to];
  }
  const angle = Math.atan2(dy, dx);
  const spread = (28 * Math.PI) / 180;
  return [
    {
      x: to.x - headLen * Math.cos(angle - spread),
      y: to.y - headLen * Math.sin(angle - spread),
    },
    {
      x: to.x - headLen * Math.cos(angle + spread),
      y: to.y - headLen * Math.sin(angle + spread),
    },
  ];
}

export function buildSvgPathFromPoints(
  points: AnnotationPoint[],
  width: number,
  height: number,
): string {
  if (points.length === 0) return '';
  return points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${(pt.x * width).toFixed(1)} ${(pt.y * height).toFixed(1)}`)
    .join(' ');
}

function deriveAnnotatedFilename(originalName: string): string {
  const clean = originalName.trim() || 'image.png';
  const dotIdx = clean.lastIndexOf('.');
  const stem = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
  return `${stem}-annotated.png`;
}

export async function burnAnnotationsToPngFile(
  src: string,
  strokes: AnnotationStroke[],
  originalName: string,
): Promise<File> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load image for annotation'));
    el.src = src;
  });

  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.drawImage(img, 0, 0, w, h);

  const scaleFactor = Math.max(w, h);
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    const strokePx = Math.max(2.5, (stroke.width * scaleFactor) / 420);
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = strokePx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.tool === 'pen') {
      ctx.beginPath();
      stroke.points.forEach((pt, idx) => {
        const px = pt.x * w;
        const py = pt.y * h;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      if (stroke.points.length === 1) {
        const pt = stroke.points[0];
        ctx.arc(pt.x * w, pt.y * h, strokePx / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.stroke();
      }
    } else if (stroke.tool === 'rect' && stroke.points.length >= 2) {
      const start = stroke.points[0];
      const end = stroke.points[stroke.points.length - 1];
      const rx = Math.min(start.x, end.x) * w;
      const ry = Math.min(start.y, end.y) * h;
      const rw = Math.abs(end.x - start.x) * w;
      const rh = Math.abs(end.y - start.y) * h;
      ctx.strokeRect(rx, ry, rw, rh);
    } else if (stroke.tool === 'arrow' && stroke.points.length >= 2) {
      const start = { x: stroke.points[0].x * w, y: stroke.points[0].y * h };
      const end = {
        x: stroke.points[stroke.points.length - 1].x * w,
        y: stroke.points[stroke.points.length - 1].y * h,
      };
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      const headLen = Math.max(12, strokePx * 4.2);
      const [p1, p2] = buildArrowHeadPoints(start, end, headLen);
      ctx.beginPath();
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.closePath();
      ctx.fill();
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (out) => (out ? resolve(out) : reject(new Error('Failed to encode annotated PNG'))),
      'image/png',
    );
  });
  return new File([blob], deriveAnnotatedFilename(originalName), { type: 'image/png' });
}

export function dispatchAttachFilesToComposer(files: File[]): void {
  if (typeof window === 'undefined' || files.length === 0) return;
  window.dispatchEvent(new CustomEvent('mateone:attach-files', { detail: { files } }));
}
