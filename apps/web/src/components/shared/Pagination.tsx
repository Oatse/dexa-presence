import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../ui/button';

export function Pagination({
  label,
  page,
  totalPages,
  total,
  limit,
  onPage,
}: {
  label: string;
  page: number;
  totalPages: number;
  total: number;
  limit: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, totalPages);
  const start = pages <= 7 ? 2 : Math.max(2, Math.min(page - 1, pages - 3));
  const end =
    pages <= 7 ? pages - 1 : Math.min(pages - 1, Math.max(page + 1, 4));
  const numbers = Array.from(
    { length: Math.max(0, end - start + 1) },
    (_, i) => start + i,
  );
  const items = [
    1,
    ...(start > 2 ? ['start-gap'] : []),
    ...numbers,
    ...(end < pages - 1 ? ['end-gap'] : []),
    ...(pages > 1 ? [pages] : []),
  ];
  return (
    <nav
      aria-label={label}
      className="mt-4 flex flex-wrap items-center justify-center gap-3 sm:justify-between"
    >
      <p className="hidden text-sm text-secondary tabular-nums sm:block">
        Menampilkan {total === 0 || page > pages ? 0 : (page - 1) * limit + 1}–
        {page > pages ? 0 : Math.min(page * limit, total)} dari {total}
      </p>
      <div className="flex items-center gap-1">
        <Button
          variant="secondary"
          size="icon"
          aria-label="Sebelumnya"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </Button>
        <span
          aria-label={`Halaman ${page} dari ${pages}`}
          className="min-w-16 text-center text-sm tabular-nums sm:hidden"
        >
          {page} / {pages}
        </span>
        <div className="hidden items-center gap-1 sm:flex">
          {items.map((item) =>
            typeof item === 'number' ? (
              <Button
                key={item}
                variant="secondary"
                size="icon"
                aria-label={`Halaman ${item}`}
                aria-current={page === item ? 'page' : undefined}
                className="aria-[current=page]:border-text aria-[current=page]:bg-text aria-[current=page]:text-white"
                onClick={() => onPage(item)}
              >
                {item}
              </Button>
            ) : (
              <span
                key={item}
                className="px-2 text-secondary"
                aria-hidden="true"
              >
                …
              </span>
            ),
          )}
        </div>
        <Button
          variant="secondary"
          size="icon"
          aria-label="Berikutnya"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
