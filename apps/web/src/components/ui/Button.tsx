import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';

export type UiButtonVariant = 'primary' | 'secondary' | 'ghost' | 'toolbar' | 'pill' | 'danger';
export type UiButtonSize = 'xs' | 'sm' | 'md' | 'icon';

export interface UiButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: UiButtonVariant;
  size?: UiButtonSize;
  active?: boolean;
  children?: ReactNode;
}

export function UiButton({
  variant = 'secondary',
  size = 'md',
  active = false,
  className = '',
  style,
  type = 'button',
  children,
  ...rest
}: UiButtonProps) {
  const sizeClass: Record<UiButtonSize, string> = {
    xs: 'h-7 rounded-lg px-2 text-[11px]',
    sm: 'h-8 rounded-lg px-3 text-xs',
    md: 'h-9 rounded-lg px-4 text-xs',
    icon: 'h-7 w-7 rounded-lg p-0',
  };

  const variantClass: Record<UiButtonVariant, string> = {
    primary: 'font-medium text-white hover:opacity-90 transition-opacity',
    secondary: 'border font-medium mo-hover',
    ghost: 'mo-hover',
    toolbar: 'h-7 rounded-lg border px-2.5 text-xs font-medium mo-hover',
    pill: 'h-7 rounded-full border px-2.5 text-[11px] font-medium mo-hover',
    danger: 'text-red-500 hover:bg-red-500/10 transition-colors',
  };

  const variantStyle: CSSProperties =
    variant === 'primary'
      ? { backgroundColor: 'var(--mo-accent-primary)' }
      : variant === 'secondary' || variant === 'toolbar' || variant === 'pill'
        ? {
            backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
            borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
            color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
          }
        : variant === 'ghost'
          ? {
              backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
              color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
            }
          : {};

  return (
    <button
      type={type}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 leading-none whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${
        variant === 'toolbar' || variant === 'pill' ? variantClass[variant] : `${sizeClass[size]} ${variantClass[variant]}`
      } ${className}`}
      style={{ ...variantStyle, ...style }}
      {...rest}
    >
      {children}
    </button>
  );
}
