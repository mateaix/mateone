import {
  uploadImageAttachment,
  type ChatMessageContent,
  type ChatMessageContentPart,
} from '../../lib/localRuntime';
import type { AttachedContextChip } from './composerPalette';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGES_PER_TURN = 5;
export const MAX_INLINE_DATA_URL_BYTES = 600_000;

export const UPLOAD_IMAGE_MAX_LONG_EDGE = 1600;
export const UPLOAD_IMAGE_MIN_SHORT_EDGE = 640;
export const UPLOAD_IMAGE_MAX_PIXELS = 4_000_000;
export const UPLOAD_IMAGE_HARD_MAX_LONG_EDGE = 4096;

export interface UploadImageResizeLimits {
  maxLongEdge?: number;
  minShortEdge?: number;
  maxPixels?: number;
  hardMaxLongEdge?: number;
}

export interface UploadImageResizeTarget {
  width: number;
  height: number;
  longEdge: number;
}

function normalizePositiveDim(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

export function planUploadImageResize(
  width?: number | null,
  height?: number | null,
  limits: UploadImageResizeLimits = {},
): UploadImageResizeTarget | null {
  const w = normalizePositiveDim(width);
  const h = normalizePositiveDim(height);
  if (w <= 0 || h <= 0) return null;

  const hardMaxLongEdge = Math.max(
    1,
    Math.floor(limits.hardMaxLongEdge && limits.hardMaxLongEdge > 0 ? limits.hardMaxLongEdge : UPLOAD_IMAGE_HARD_MAX_LONG_EDGE),
  );
  const maxLongEdge = Math.min(
    limits.maxLongEdge && limits.maxLongEdge > 0 ? limits.maxLongEdge : UPLOAD_IMAGE_MAX_LONG_EDGE,
    hardMaxLongEdge,
  );
  const minShortEdge =
    limits.minShortEdge && limits.minShortEdge > 0 ? limits.minShortEdge : UPLOAD_IMAGE_MIN_SHORT_EDGE;
  const maxPixels = Math.max(
    1,
    limits.maxPixels && limits.maxPixels > 0 ? limits.maxPixels : UPLOAD_IMAGE_MAX_PIXELS,
  );

  const longEdge = Math.max(w, h);
  const shortEdge = Math.min(w, h);
  const totalPixels = w * h;
  if (longEdge <= maxLongEdge && totalPixels <= maxPixels) return null;

  let scale = maxLongEdge / longEdge;
  const shortFloor = Math.min(shortEdge, minShortEdge);
  if (shortEdge * scale < shortFloor) {
    scale = shortFloor / shortEdge;
  }
  if (totalPixels * scale * scale > maxPixels) {
    scale = Math.min(scale, Math.sqrt(maxPixels / totalPixels));
  }
  if (longEdge * scale > hardMaxLongEdge) {
    scale = Math.min(scale, hardMaxLongEdge / longEdge);
  }
  if (scale >= 1) return null;

  const roundedLong = Math.min(Math.max(1, Math.round(longEdge * scale)), hardMaxLongEdge);
  const shortUpperBound = Math.max(1, Math.ceil((shortEdge * roundedLong) / longEdge));
  const targetLong = Math.max(1, Math.min(roundedLong, Math.floor(maxPixels / shortUpperBound)));
  if (targetLong >= longEdge) return null;

  const targetShort = Math.max(1, Math.round((shortEdge * targetLong) / longEdge));
  return {
    width: w >= h ? targetLong : targetShort,
    height: h > w ? targetLong : targetShort,
    longEdge: targetLong,
  };
}

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const IMAGE_EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

export interface ParsedImageAttachment {
  name: string;
  mime: string;
  path?: string;
  dataUrl?: string;
}

export function normalizeImageMime(file: File): string | null {
  const rawType = file.type?.trim().toLowerCase();
  if (rawType && ALLOWED_IMAGE_MIME.has(rawType)) {
    return rawType === 'image/jpg' ? 'image/jpeg' : rawType;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return IMAGE_EXT_MIME[ext] ?? null;
}

export function isImageFile(file: File): boolean {
  if (file.type?.toLowerCase().startsWith('image/')) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return ext in IMAGE_EXT_MIME;
}

export function formatImageBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function buildPastedImageName(mimeType: string, seq: number): string {
  const ext = mimeType.includes('jpeg')
    ? 'jpg'
    : mimeType.includes('webp')
      ? 'webp'
      : mimeType.includes('gif')
        ? 'gif'
        : 'png';
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return seq > 0 ? `pasted-image-${stamp}-${seq}.${ext}` : `pasted-image-${stamp}.${ext}`;
}

function normalizeClipboardImageFile(file: File, seq: number): File {
  const lower = (file.name || '').trim().toLowerCase();
  const isGeneric = !lower || lower === 'image.png' || lower === 'image.jpg' || lower === 'image.jpeg' || lower === 'blob';
  if (!isGeneric) return file;
  const mime = normalizeImageMime(file) ?? (file.type || 'image/png');
  const uniqueName = buildPastedImageName(mime, seq);
  try {
    return new File([file], uniqueName, { type: mime });
  } catch {
    return file;
  }
}

export function extractClipboardFiles(data: DataTransfer | null): {
  images: File[];
  otherFiles: File[];
} {
  const images: File[] = [];
  const otherFiles: File[] = [];
  if (!data) return { images, otherFiles };

  const items = Array.from(data.items ?? []);
  let foundFromItems = false;
  let seq = 0;

  for (const item of items) {
    if (item.kind !== 'file') continue;
    const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => { isDirectory?: boolean } | null }).webkitGetAsEntry?.();
    if (entry?.isDirectory) continue;
    const rawFile = item.getAsFile();
    if (!rawFile) continue;
    foundFromItems = true;
    if (item.type?.toLowerCase().startsWith('image/') || isImageFile(rawFile)) {
      images.push(normalizeClipboardImageFile(rawFile, seq));
      seq += 1;
    } else {
      otherFiles.push(rawFile);
    }
  }

  if (!foundFromItems) {
    for (const rawFile of Array.from(data.files ?? [])) {
      if (isImageFile(rawFile)) {
        images.push(normalizeClipboardImageFile(rawFile, seq));
        seq += 1;
      } else {
        otherFiles.push(rawFile);
      }
    }
  }

  return { images, otherFiles };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read file as data URL'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(file);
  });
}

async function downscaleDataUrlIfNeeded(
  dataUrl: string,
  mimeType?: string,
  maxChars = MAX_INLINE_DATA_URL_BYTES,
): Promise<string> {
  const convertWebp = (mimeType || '').toLowerCase() === 'image/webp' || dataUrl.startsWith('data:image/webp;');
  if (!convertWebp && dataUrl.length <= maxChars) return dataUrl;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return dataUrl;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = dataUrl;
    });
    const planned = planUploadImageResize(img.width, img.height);
    if (!convertWebp && !planned && dataUrl.length <= maxChars) {
      return dataUrl;
    }
    const width = planned?.width ?? Math.max(1, img.width || 1);
    const height = planned?.height ?? Math.max(1, img.height || 1);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, width, height);
    const jpeg = canvas.toDataURL('image/jpeg', 0.85);
    if (convertWebp) {
      const png = canvas.toDataURL('image/png');
      return png.length <= jpeg.length && png.length <= maxChars ? png : jpeg;
    }
    return jpeg.length < dataUrl.length ? jpeg : dataUrl;
  } catch {
    return dataUrl;
  }
}

export type StageImageResult =
  | { ok: true; chip: AttachedContextChip }
  | { ok: false; reason: 'unsupported' | 'too-large' | 'read-failed'; fileName: string };

export async function readAndStageImageFile(file: File): Promise<StageImageResult> {
  const mimeType = normalizeImageMime(file);
  if (!mimeType) {
    return { ok: false, reason: 'unsupported', fileName: file.name || 'image' };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return { ok: false, reason: 'too-large', fileName: file.name || 'image' };
  }

  let rawDataUrl: string;
  try {
    rawDataUrl = await readFileAsDataUrl(file);
  } catch {
    return { ok: false, reason: 'read-failed', fileName: file.name || 'image' };
  }

  let savedPath: string | undefined;
  let finalMime = mimeType;
  try {
    const saved = await uploadImageAttachment({
      name: file.name || 'pasted-image.png',
      mimeType,
      dataBase64: rawDataUrl,
    });
    savedPath = saved.path;
    finalMime = saved.mime_type || mimeType;
  } catch {
    // Local runtime offline: keep inline data URL so vision models still receive the image.
  }

  const inlineDataUrl = await downscaleDataUrlIfNeeded(rawDataUrl, finalMime);
  if (inlineDataUrl.startsWith('data:image/jpeg;')) {
    finalMime = 'image/jpeg';
  } else if (inlineDataUrl.startsWith('data:image/png;')) {
    finalMime = 'image/png';
  }

  return {
    ok: true,
    chip: {
      key: `image:${file.name}:${file.size}:${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'image',
      label: file.name || 'pasted-image.png',
      path: savedPath,
      mimeType: finalMime,
      dataUrl: inlineDataUrl,
      sizeBytes: file.size,
    },
  };
}

export function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeXmlAttr(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function readXmlAttr(attrs: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs);
  return match ? unescapeXmlAttr(match[1]) : undefined;
}

export function serializeAttachedImageTag(chip: AttachedContextChip): string {
  const attrs = [
    `name="${escapeXmlAttr(chip.label)}"`,
    `mime="${escapeXmlAttr(chip.mimeType || 'image/png')}"`,
  ];
  if (chip.path) attrs.push(`path="${escapeXmlAttr(chip.path)}"`);
  if (chip.dataUrl) attrs.push(`data-url="${escapeXmlAttr(chip.dataUrl)}"`);
  const body = chip.path ? `Attached image saved at: ${chip.path}` : `[attached image: ${chip.label}]`;
  return `<attached-image ${attrs.join(' ')}>${body}</attached-image>`;
}

const ATTACHED_IMAGE_RE = /<attached-image\b([^>]*)>[\s\S]*?<\/attached-image>\s*/g;

export function parseAttachedImagesFromPrompt(raw: string): {
  images: ParsedImageAttachment[];
  cleanedText: string;
} {
  const images: ParsedImageAttachment[] = [];
  const cleanedText = raw
    .replace(ATTACHED_IMAGE_RE, (_full, attrs: string) => {
      images.push({
        name: readXmlAttr(attrs, 'name') || 'image',
        mime: readXmlAttr(attrs, 'mime') || 'image/png',
        path: readXmlAttr(attrs, 'path'),
        dataUrl: readXmlAttr(attrs, 'data-url'),
      });
      return '';
    })
    .trim();
  return { images, cleanedText };
}

export function buildMultimodalChatContent(promptText: string): ChatMessageContent {
  const { images, cleanedText } = parseAttachedImagesFromPrompt(promptText);
  const withUrl = images.filter((img) => Boolean(img.dataUrl));
  if (withUrl.length === 0) return promptText;

  const parts: ChatMessageContentPart[] = [
    { type: 'text', text: cleanedText || 'Please inspect the attached image(s).' },
  ];
  for (const img of withUrl) {
    parts.push({ type: 'image_url', image_url: { url: img.dataUrl! } });
  }
  return parts;
}

export function formatImageAttachmentPathNote(img: {
  name: string;
  path?: string | null;
  mime?: string | null;
}): string {
  const sanitize = (raw: string) => raw.replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ').trim();
  const safeName = sanitize(img.name) || 'image';
  const safePath = img.path ? sanitize(img.path) : '';
  return safePath ? `[Image: ${safeName} (${safePath})]` : `[Image: ${safeName}]`;
}

export function stripImageDataUrlsForCli(promptText: string): string {
  return promptText.replace(ATTACHED_IMAGE_RE, (_full, attrs: string) => {
    const name = readXmlAttr(attrs, 'name') || 'image';
    const path = readXmlAttr(attrs, 'path');
    if (path) {
      return `<attached-image name="${escapeXmlAttr(name)}" path="${escapeXmlAttr(path)}">Attached image saved locally at: ${path}</attached-image>\n`;
    }
    return `[attached image: ${name}]\n`;
  });
}
