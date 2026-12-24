export interface UiSegmentOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  testId?: string;
}

export function UiSegmentedControl<T extends string = string>({
  value,
  onChange,
  options,
  className = '',
  compact = false,
}: {
  value: T;
  onChange: (value: T) => void;
  options: UiSegmentOption<T>[];
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`${compact ? 'flex w-full' : 'inline-flex'} items-center rounded-full border p-0.5 ${className}`}
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            data-testid={opt.testId}
            onClick={() => onChange(opt.id)}
            className={`inline-flex h-7 cursor-pointer items-center justify-center rounded-full leading-none whitespace-nowrap transition-colors ${
              compact ? 'min-w-0 flex-1 gap-1 px-1.5 text-[11px]' : 'shrink-0 gap-1.5 px-3 text-xs'
            } ${
              active ? 'font-medium shadow-2xs' : 'mo-hover'
            }`}
            style={{
              backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
              color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
            }}
          >
            <span className="leading-none">{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span className="text-[10px] leading-none opacity-75">{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
