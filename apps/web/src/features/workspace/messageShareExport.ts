import { parseUserDisplayParts, stripThinkingTags } from './workspaceTypes';

export interface ShareableMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachmentNames?: string[];
  createdAt?: number;
}

const WIDE_CHAR_RE =
  /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/;

export function escapeMarkdownAttachmentName(name: string): string {
  const normalized = name.replace(/[\r\n]+/g, ' ').trim();
  const escaped = normalized
    .replace(/\\/g, '\\\\')
    .replace(/&/g, '\\&')
    .replace(/([`*_[\]<>])/g, '\\$1');
  if (/^([-+*#]|\d+[.)])\s/.test(escaped)) {
    return `\\${escaped}`;
  }
  return escaped;
}

export function formatUserMessageForCopy(raw: string): string {
  const body = extractShareableMessageText('user', raw);
  const names = extractShareableAttachmentNames('user', raw);
  if (names.length === 0) return body;
  const attLine = `Attachments: ${names.map((n) => escapeMarkdownAttachmentName(n)).join(', ')}`;
  return body ? `${body}\n\n${attLine}` : attLine;
}

export function extractShareableAttachmentNames(
  role: 'user' | 'assistant',
  raw: string,
): string[] {
  if (role !== 'user' || !raw) return [];
  const parts = parseUserDisplayParts(raw);
  const seen = new Set<string>();
  const names: string[] = [];
  for (const att of parts.attachments) {
    const label = att.label?.trim();
    if (label && !seen.has(label)) {
      seen.add(label);
      names.push(label);
    }
  }
  for (const img of parts.images) {
    const label = img.name?.trim();
    if (label && !seen.has(label)) {
      seen.add(label);
      names.push(label);
    }
  }
  return names;
}

export function extractShareableMessageText(
  role: 'user' | 'assistant',
  raw: string,
): string {
  if (role === 'user') {
    return parseUserDisplayParts(raw).bodyText.trim();
  }
  return stripThinkingTags(raw).trim();
}

export function formatMessagesAsMarkdown(
  messages: ShareableMessage[],
  sessionTitle?: string | null,
): string {
  const title = (sessionTitle ?? '').trim() || 'MateOne Conversation';
  const sections = messages.map((msg) => {
    const heading = msg.role === 'user' ? '### User' : '### Assistant';
    const rawBody = msg.text.trim();
    const attachmentLine =
      msg.role === 'user' && msg.attachmentNames && msg.attachmentNames.length > 0
        ? `Attachments: ${msg.attachmentNames.map((n) => escapeMarkdownAttachmentName(n)).join(', ')}`
        : '';
    const body = rawBody
      ? attachmentLine
        ? `${rawBody}\n\n${attachmentLine}`
        : rawBody
      : attachmentLine || '_(empty)_';
    return `${heading}\n\n${body}`;
  });
  return `# ${title}\n\n${sections.join('\n\n---\n\n')}\n`;
}

function charWidth(ch: string): number {
  return WIDE_CHAR_RE.test(ch) ? 2 : 1;
}

export function wrapTextLines(text: string, maxUnitsPerLine: number): string[] {
  const limit = Math.max(8, maxUnitsPerLine);
  const paragraphs = text.split(/\r?\n/);
  const result: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      result.push('');
      continue;
    }
    let current = '';
    let units = 0;
    for (const ch of para) {
      const w = charWidth(ch);
      if (units + w > limit && current.length > 0) {
        result.push(current);
        current = ch;
        units = w;
      } else {
        current += ch;
        units += w;
      }
    }
    if (current) {
      result.push(current);
    }
  }
  return result.length > 0 ? result : [''];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export async function renderMessagesToSharePng(
  messages: ShareableMessage[],
  options: {
    title?: string | null;
    theme: 'dark' | 'light';
    subtitle?: string;
  },
): Promise<Blob> {
  const isDark = options.theme === 'dark';
  const palette = isDark
    ? {
        canvasBg: '#141413',
        cardBg: '#1c1c1a',
        border: '#2f2f2c',
        fgPrimary: '#ececec',
        fgSecondary: '#b4b4b0',
        fgMuted: '#84847f',
        userBubble: '#2c2c2a',
        assistantBubble: '#222220',
        accent: '#3b82f6',
      }
    : {
        canvasBg: '#f4f4f1',
        cardBg: '#ffffff',
        border: '#e5e5e0',
        fgPrimary: '#181817',
        fgSecondary: '#52524e',
        fgMuted: '#85857e',
        userBubble: '#eef0f4',
        assistantBubble: '#fafaf8',
        accent: '#2563eb',
      };

  const dpr = 2;
  const logicalW = 760;
  const outerPad = 28;
  const cardW = logicalW - outerPad * 2;
  const innerPad = 28;
  const contentW = cardW - innerPad * 2;
  const maxLinesPerMessage = 34;
  const lineH = 22;
  const fontBody = '14px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif';
  const fontRole = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const fontTitle = '600 18px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif';

  const wrappedBlocks = messages.map((msg) => {
    const rawBody = msg.text.trim();
    const attachmentLine =
      msg.role === 'user' && msg.attachmentNames && msg.attachmentNames.length > 0
        ? `Attachments: ${msg.attachmentNames.join(', ')}`
        : '';
    const displayText = rawBody
      ? attachmentLine
        ? `${rawBody}\n\n${attachmentLine}`
        : rawBody
      : attachmentLine || '(empty)';
    const rawLines = wrapTextLines(displayText, 74);
    const truncated = rawLines.length > maxLinesPerMessage;
    const lines = truncated
      ? [...rawLines.slice(0, maxLinesPerMessage - 1), '…']
      : rawLines;
    return { msg, lines };
  });

  const headerH = 74;
  const footerH = 44;
  const gap = 16;
  const maxTotalH = 3800;

  let bodyH = 0;
  const layoutBlocks: Array<{ msg: ShareableMessage; lines: string[]; blockH: number }> = [];
  for (const b of wrappedBlocks) {
    const blockH = 24 + b.lines.length * lineH + 22;
    if (outerPad * 2 + headerH + bodyH + blockH + footerH > maxTotalH && layoutBlocks.length > 0) {
      break;
    }
    layoutBlocks.push({ ...b, blockH });
    bodyH += blockH + gap;
  }
  if (layoutBlocks.length > 0) bodyH -= gap;

  const logicalH = Math.max(240, outerPad * 2 + headerH + bodyH + footerH + 16);

  const canvas = document.createElement('canvas');
  canvas.width = logicalW * dpr;
  canvas.height = logicalH * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.scale(dpr, dpr);

  // Outer canvas background
  ctx.fillStyle = palette.canvasBg;
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Inner card container
  drawRoundedRect(ctx, outerPad, outerPad, cardW, logicalH - outerPad * 2, 20);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Header
  const titleText = (options.title ?? '').trim() || 'MateOne Conversation';
  ctx.fillStyle = palette.accent;
  drawRoundedRect(ctx, outerPad + innerPad, outerPad + 24, 24, 24, 7);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 13px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('M', outerPad + innerPad + 6.5, outerPad + 40.5);

  ctx.fillStyle = palette.fgPrimary;
  ctx.font = fontTitle;
  const clippedTitle = titleText.length > 46 ? `${titleText.slice(0, 45)}…` : titleText;
  ctx.fillText(clippedTitle, outerPad + innerPad + 34, outerPad + 42);

  ctx.strokeStyle = palette.border;
  ctx.beginPath();
  ctx.moveTo(outerPad + innerPad, outerPad + headerH - 8);
  ctx.lineTo(outerPad + cardW - innerPad, outerPad + headerH - 8);
  ctx.stroke();

  // Message bubbles
  let cursorY = outerPad + headerH + 8;
  for (const block of layoutBlocks) {
    const isUser = block.msg.role === 'user';
    drawRoundedRect(ctx, outerPad + innerPad, cursorY, contentW, block.blockH, 14);
    ctx.fillStyle = isUser ? palette.userBubble : palette.assistantBubble;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = isUser ? palette.accent : palette.fgSecondary;
    ctx.font = fontRole;
    ctx.fillText(isUser ? 'USER' : 'MATEONE', outerPad + innerPad + 16, cursorY + 20);

    ctx.fillStyle = palette.fgPrimary;
    ctx.font = fontBody;
    block.lines.forEach((line, idx) => {
      ctx.fillText(line, outerPad + innerPad + 16, cursorY + 42 + idx * lineH);
    });

    cursorY += block.blockH + gap;
  }

  // Footer
  const footerY = logicalH - outerPad - 18;
  ctx.fillStyle = palette.fgMuted;
  ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const meta =
    options.subtitle ??
    `Exported from MateOne · ${layoutBlocks.length} message(s)`;
  ctx.fillText(meta, outerPad + innerPad, footerY);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to render PNG share card'))),
      'image/png',
    );
  });
}

export function downloadBlobFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function copyPngBlobToClipboard(blob: Blob): Promise<boolean> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}
