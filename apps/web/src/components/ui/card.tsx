import type { HTMLAttributes } from 'react';

/** The one surface style: white, hairline border, barely-there shadow. */
export function Card({
  as: Tag = 'section',
  className = '',
  ...props
}: HTMLAttributes<HTMLElement> & { as?: 'section' | 'article' | 'div' }) {
  return (
    <Tag
      className={`rounded-2xl border border-border bg-surface shadow-xs ${className}`}
      {...props}
    />
  );
}
