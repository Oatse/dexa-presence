import type { ReactNode } from 'react';

/** Desktop table surface; pages render their own mobile cards below md. */
export function DataTable({
  caption,
  columns,
  children,
}: {
  caption: string;
  columns: string[];
  children: ReactNode;
}) {
  return (
    <div className="-mx-8 hidden overflow-x-auto border-y border-border md:block">
      <table className="data-table w-full border-collapse text-left text-[13px] tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 bg-subtle">
          <tr>
            {columns.map((title) => (
              <th
                key={title}
                scope="col"
                className="whitespace-nowrap px-4 py-2.5 text-xs font-medium text-secondary"
              >
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
