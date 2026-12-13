import type { ReactNode } from 'react';

export interface UiPageHeaderProps {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}

export function UiPageHeader({
  icon,
  title,
  subtitle,
  actions,
  className = '',
}: UiPageHeaderProps) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-4 ${className}`}>
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight leading-snug">
          {icon}
          <span className="truncate">{title}</span>
        </h1>
        {subtitle && (
          <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
