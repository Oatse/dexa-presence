export function Skeleton() {
  return (
    <div role="status" className="space-y-4 p-6">
      <span className="sr-only">Memuat halaman…</span>
      <div className="h-6 w-48 animate-pulse rounded-lg bg-neutral-soft" />
      <div className="h-28 animate-pulse rounded-xl bg-neutral-soft" />
    </div>
  );
}
