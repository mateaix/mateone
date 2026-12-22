import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useI18n } from '../../i18n';

export const USER_MESSAGE_COLLAPSE_LINE_THRESHOLD = 12;

const WIDE_CHAR_RE =
  /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/g;

export function estimateVisualLines(text: string, charsPerLine = 56): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const rows = trimmed.split(/\r?\n/);
  let total = 0;
  for (const row of rows) {
    if (!row) {
      total += 1;
      continue;
    }
    const wideCount = row.match(WIDE_CHAR_RE)?.length ?? 0;
    const width = row.length + wideCount;
    total += Math.max(1, Math.ceil(width / charsPerLine));
  }
  return total;
}

export function countDisplayUserLines(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const logicalLines = trimmed.split(/\r?\n/).length;
  if (logicalLines >= 2) return logicalLines;
  return estimateVisualLines(trimmed);
}

export function shouldCollapseUserMessage(
  text: string,
  threshold = USER_MESSAGE_COLLAPSE_LINE_THRESHOLD,
): boolean {
  return estimateVisualLines(text) > threshold;
}

export function CollapsibleUserMessage({ text }: { text: string }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  const visualLineCount = useMemo(() => estimateVisualLines(text), [text]);
  const displayLineCount = useMemo(() => countDisplayUserLines(text), [text]);
  const collapsible = visualLineCount > USER_MESSAGE_COLLAPSE_LINE_THRESHOLD;

  if (!collapsible) {
    return <div>{text}</div>;
  }

  return (
    <div className="relative">
      <div
        className={expanded ? '' : 'max-h-[240px] overflow-hidden'}
        style={{ transition: 'max-height 180ms ease' }}
      >
        {text}
      </div>
      {!expanded && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-7 h-12"
          style={{
            background: 'linear-gradient(to top, var(--mo-bg-elevated), transparent)',
          }}
        />
      )}
      <div className="mt-1.5 flex justify-end">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          data-testid="user-msg-collapse-toggle"
          className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {expanded ? (
            <>
              <ChevronUp className="h-3 w-3" />
              <span>{t('chat.showLess')}</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3 w-3" />
              <span>{t('chat.showMoreLines', { lines: displayLineCount })}</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
