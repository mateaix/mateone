import type { ReactNode } from 'react';

export interface UiStatusToggleProps {
  enabled: boolean;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  ariaLabel?: string;
  testId?: string;
}

export function UiStatusToggle({
  enabled,
  label,
  onClick,
  disabled = false,
  ariaLabel,
  testId,
}: UiStatusToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={ariaLabel ?? label}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-2 rounded-full border pl-2.5 pr-2 text-[11px] font-medium leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        backgroundColor: enabled ? 'var(--mo-bg-elevated)' : 'transparent',
        borderColor: 'var(--mo-border-default)',
        color: enabled ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
      }}
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className="relative inline-flex h-3.5 w-6 shrink-0 items-center rounded-full transition-colors"
        style={{
          backgroundColor: enabled ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
        }}
      >
        <span
          className={`inline-block h-2.5 w-2.5 rounded-full transition-transform ${
            enabled ? 'translate-x-3' : 'translate-x-0.5'
          }`}
          style={{
            backgroundColor: enabled ? 'var(--mo-send-fg)' : 'var(--mo-bg-canvas)',
          }}
        />
      </span>
    </button>
  );
}

export interface UiStatusBadgeProps {
  active?: boolean;
  label: ReactNode;
  showDot?: boolean;
}

export function UiStatusBadge({
  active = false,
  label,
  showDot = true,
}: UiStatusBadgeProps) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium leading-none"
      style={{
        backgroundColor: 'var(--mo-pill-bg)',
        borderColor: 'var(--mo-border-default)',
        color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
      }}
    >
      {showDot && (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            active ? 'bg-emerald-600/85 dark:bg-emerald-400/85' : 'bg-zinc-400/60'
          }`}
        />
      )}
      <span>{label}</span>
    </span>
  );
}
