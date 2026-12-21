import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

export function parseSetupGuideSteps(raw: string): string[] {
  return raw
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean);
}

export function ImSetupGuideAccordion({
  title,
  steps,
}: {
  title: string;
  steps: string[];
}) {
  const [open, setOpen] = useState(false);
  if (steps.length === 0) return null;

  return (
    <div
      className="rounded-xl border"
      style={{
        borderColor: 'var(--mo-border-default)',
        backgroundColor: 'var(--mo-bg-surface)',
      }}
    >
      <button
        type="button"
        data-testid="im-setup-guide-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium transition-colors"
        style={{ color: 'var(--mo-fg-secondary)' }}
      >
        <span>{title}</span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
        )}
      </button>

      {open && (
        <ol
          data-testid="im-setup-guide-steps"
          className="space-y-2 border-t px-3 py-2.5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {steps.map((step, idx) => (
            <li key={`${idx}-${step.slice(0, 12)}`} className="flex items-start gap-2 text-xs">
              <span
                className="mt-0.5 inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border text-[10px] font-medium tabular-nums"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-elevated)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {idx + 1}
              </span>
              <span className="leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                {step}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
