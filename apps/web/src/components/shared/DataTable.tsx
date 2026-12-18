import type { ReactNode } from 'react';
import { Card } from '../ui/card';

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
    <Card as="div" className="hidden overflow-x-auto md:block">
      <table className="data-table w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-subtle">
          <tr>
            {columns.map((title) => (
              <th
                key={title}
                scope="col"
                className="whitespace-nowrap px-5 py-3 text-xs font-medium text-secondary"
              >
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </Card>
  );
}
