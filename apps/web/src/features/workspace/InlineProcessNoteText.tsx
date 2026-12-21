import { Fragment } from 'react';

const INLINE_CODE_SPLIT_RE = /(`[^`\n]+`)/g;

export function splitProcessNoteSegments(text: string): Array<{ text: string; isCode: boolean }> {
  if (!text) return [];
  const parts = text.split(INLINE_CODE_SPLIT_RE);
  const out: Array<{ text: string; isCode: boolean }> = [];
  for (const part of parts) {
    if (!part) continue;
    if (part.length >= 2 && part.startsWith('`') && part.endsWith('`')) {
      const inner = part.slice(1, -1);
      if (inner.length > 0) {
        out.push({ text: inner, isCode: true });
        continue;
      }
    }
    out.push({ text: part, isCode: false });
  }
  return out;
}

export function InlineProcessNoteText({ text }: { text: string }) {
  const segments = splitProcessNoteSegments(text);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.isCode ? (
          <code
            key={idx}
            className="rounded px-1 py-px font-mono text-[11px]"
            style={{
              backgroundColor: 'var(--mo-pill-bg)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {seg.text}
          </code>
        ) : (
          <Fragment key={idx}>{seg.text}</Fragment>
        ),
      )}
    </>
  );
}
