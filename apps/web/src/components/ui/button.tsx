import type { ButtonHTMLAttributes } from 'react';

export function Button({
  className = '',
  variant = 'primary',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary';
}) {
  return (
    <button
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${variant === 'primary' ? 'bg-primary text-white hover:bg-primary-hover' : 'border border-border bg-surface text-text hover:bg-canvas'} ${className}`}
      {...props}
    />
  );
}
