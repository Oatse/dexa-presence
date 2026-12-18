import type { ButtonHTMLAttributes } from 'react';

const variants = {
  primary:
    'bg-primary text-white shadow-xs hover:bg-primary-hover disabled:hover:bg-primary',
  secondary:
    'border border-border bg-surface text-text shadow-xs hover:border-border-strong hover:bg-subtle',
  ghost: 'text-secondary hover:bg-neutral-soft hover:text-text',
};
const sizes = {
  md: 'min-h-11 px-4 text-sm',
  /** Dense desktop tables only; keep md wherever touch is likely. */
  sm: 'min-h-9 px-3 text-[13px]',
  icon: 'size-11',
};

export function Button({
  className = '',
  variant = 'primary',
  size = 'md',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
}) {
  return (
    <button
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap transition-[background-color,border-color,color,transform] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${sizes[size]} ${variants[variant]} ${className}`}
      {...props}
    />
  );
}
