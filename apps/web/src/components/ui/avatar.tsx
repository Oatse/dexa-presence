const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');

/** Decorative initials; the name is always printed next to it. */
export function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 select-none items-center justify-center rounded-full bg-neutral-soft font-semibold text-neutral-strong ring-1 ring-border size-9 text-xs"
    >
      {initials(name)}
    </span>
  );
}
