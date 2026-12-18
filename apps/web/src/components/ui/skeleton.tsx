export function Skeleton() {
  return (
    <div role="status" className="space-y-4 p-8">
      <span className="sr-only">Memuat halaman…</span>
      <div className="h-8 w-48 animate-pulse rounded-lg bg-border" />
      <div className="h-32 animate-pulse rounded-lg bg-border" />
    </div>
  );
}
