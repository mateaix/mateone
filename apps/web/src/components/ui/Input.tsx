import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react';

export function UiInput({
  className = '',
  style,
  ...rest
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`h-9 w-full rounded-lg border px-3 text-xs leading-normal outline-none transition-colors focus:border-[var(--mo-border-focus)] ${className}`}
      style={{
        backgroundColor: 'var(--mo-bg-canvas)',
        borderColor: 'var(--mo-border-default)',
        color: 'var(--mo-fg-primary)',
        ...style,
      }}
      {...rest}
    />
  );
}

export function UiTextarea({
  className = '',
  style,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`w-full rounded-lg border p-3 text-xs leading-relaxed outline-none transition-colors focus:border-[var(--mo-border-focus)] ${className}`}
      style={{
        backgroundColor: 'var(--mo-bg-canvas)',
        borderColor: 'var(--mo-border-default)',
        color: 'var(--mo-fg-primary)',
        ...style,
      }}
      {...rest}
    />
  );
}
