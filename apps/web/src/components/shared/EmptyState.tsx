import type { LucideIcon } from 'lucide-react';
import { Card } from '../ui/card';

export function EmptyState({
  icon: Icon,
  message,
}: {
  icon: LucideIcon;
  message: string;
}) {
  return (
    <Card
      as="div"
      className="flex flex-col items-center gap-3 px-6 py-12 text-center"
    >
      <Icon size={24} aria-hidden="true" className="text-muted" />
      <p className="text-sm text-secondary">{message}</p>
    </Card>
  );
}
