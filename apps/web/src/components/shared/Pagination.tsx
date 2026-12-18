import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../ui/button';

export function Pagination({
  label,
  page,
  totalPages,
  onPage,
}: {
  label: string;
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
}) {
  return (
    <nav
      aria-label={label}
      className="mt-4 flex items-center justify-between gap-3"
    >
      <p className="text-sm text-secondary tabular-nums">
        Halaman {page} dari {Math.max(1, totalPages)}
      </p>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className="max-sm:w-11 max-sm:px-0"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft size={16} aria-hidden="true" />
          <span className="max-sm:sr-only">Sebelumnya</span>
        </Button>
        <Button
          variant="secondary"
          className="max-sm:w-11 max-sm:px-0"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          <span className="max-sm:sr-only">Berikutnya</span>
          <ChevronRight size={16} aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
