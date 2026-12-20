import type { AttachedContextChip } from './composerPalette';

export const LONG_PASTE_LINE_THRESHOLD = 24;
export const LONG_PASTE_CHAR_THRESHOLD = 4_000;
export const LONG_PASTE_MAX_CHARS = 2_000_000;
export const MAX_PASTED_TEXT_CHIPS = 6;

export function countPasteLines(text: string): number {
  if (!text) return 0;
  let lines = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) lines += 1;
  }
  return lines;
}

export function isLongPasteText(text: string): boolean {
  if (!text || text.length > LONG_PASTE_MAX_CHARS) return false;
  if (text.length >= LONG_PASTE_CHAR_THRESHOLD) return true;
  return countPasteLines(text) >= LONG_PASTE_LINE_THRESHOLD;
}

export function buildPastedTextChip(text: string, existingCount: number): AttachedContextChip {
  const lineCount = countPasteLines(text);
  const seq = existingCount + 1;
  return {
    key: `pasted-text:${Date.now()}:${existingCount}`,
    type: 'pasted-text',
    label: `Pasted text #${seq}`,
    content: text,
    lineCount,
    sizeBytes: text.length,
  };
}

export function serializePastedTextTag(chip: AttachedContextChip): string {
  const safeLabel = chip.label.replace(/"/g, '&quot;');
  const content = chip.content ?? '';
  const lines = chip.lineCount ?? countPasteLines(content);
  return `<pasted-text label="${safeLabel}" lines="${lines}">\n${content}\n</pasted-text>`;
}
