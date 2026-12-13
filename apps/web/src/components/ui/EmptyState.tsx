import type { ReactNode } from 'react';

export interface UiEmptyStateProps {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  children?: ReactNode;
}

export function UiEmptyState({
  icon,
  title,
  description,
  action,
  children,
}: UiEmptyStateProps) {
  return (
    <div className="mx-auto flex w-full max-w-[840px] flex-col gap-8 py-8">
      <div className="flex flex-col items-center gap-3 text-center">
        <div
          className="flex h-14 w-14 items-center justify-center rounded-full"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {icon}
        </div>
        <h2
          className="text-base font-semibold tracking-tight"
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          {title}
        </h2>
        {description && (
          <p className="max-w-md text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
            {description}
          </p>
        )}
        {action && <div className="pt-1">{action}</div>}
      </div>

      {children}
    </div>
  );
}
