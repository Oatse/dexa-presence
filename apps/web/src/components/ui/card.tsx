import type { HTMLAttributes } from 'react';

/** Quiet surface for grouped content and mobile records. */
export function Card({
  as: Tag = 'section',
  className = '',
  ...props
}: HTMLAttributes<HTMLElement> & { as?: 'section' | 'article' | 'div' }) {
  return (
    <Tag
      className={`rounded-2xl border border-border bg-surface ${className}`}
      {...props}
    />
  );
}
