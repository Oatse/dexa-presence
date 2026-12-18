import type { InputHTMLAttributes, ReactNode } from 'react';

export function Input({
  className = '',
  icon,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  /** Decorative leading icon; the field keeps its visible label. */
  icon?: ReactNode;
}) {
  const input = (
    <input
      className={`min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-text shadow-xs transition-[border-color,box-shadow] placeholder:text-muted hover:border-border-strong focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/12 aria-invalid:border-warning-strong sm:text-sm ${icon ? 'pl-10' : ''} ${className}`}
      {...props}
    />
  );
  if (!icon) return input;
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted"
      >
        {icon}
      </span>
      {input}
    </div>
  );
}
