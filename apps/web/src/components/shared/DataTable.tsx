import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

/** Desktop table surface; pages render their own mobile cards below md. */
export function DataTable({
  caption,
  columns,
  children,
  sort,
  onSort,
}: {
  caption: string;
  columns: (ReactNode | { label: string; sort: string })[];
  children: ReactNode;
  sort?: { key: string; order: 'asc' | 'desc' };
  onSort?: (key: string) => void;
}) {
  return (
    <div className="-mx-8 hidden overflow-x-auto border-y border-border md:block">
      <table className="data-table w-full border-collapse text-left text-[13px] tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-subtle">
          <tr>
            {columns.map((title, index) => {
              const column =
                typeof title === 'object' &&
                title !== null &&
                'label' in title &&
                'sort' in title
                  ? title
                  : undefined;
              const active = column !== undefined && sort?.key === column.sort;
              const Icon = active
                ? sort.order === 'asc'
                  ? ArrowUp
                  : ArrowDown
                : ArrowUpDown;
              return (
                <th
                  key={index}
                  scope="col"
                  aria-sort={
                    active
                      ? sort.order === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : undefined
                  }
                  className="whitespace-nowrap px-4 py-2.5 text-xs font-medium text-secondary"
                >
                  {column && onSort ? (
                    <button
                      type="button"
                      className={`flex w-full items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${active ? 'text-text' : ''}`}
                      onClick={() => onSort(column.sort)}
                    >
                      {column.label}
                      <Icon
                        aria-hidden="true"
                        className={`size-3.5 shrink-0 ${active ? '' : 'text-muted'}`}
                      />
                    </button>
                  ) : column ? (
                    column.label
                  ) : (
                    (title as ReactNode)
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
