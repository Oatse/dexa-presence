import { CircleAlert, type LucideIcon } from 'lucide-react';

/** Form-level error: always mounted so screen readers announce changes. */
export function FormError({
  message,
  icon: Icon = CircleAlert,
}: {
  message?: string;
  icon?: LucideIcon;
}) {
  return (
    <div aria-live="polite">
      {message && (
        <p className="flex items-start gap-2.5 rounded-xl border border-warning-strong/15 bg-warning-soft p-3 text-sm text-warning-strong">
          <Icon size={18} aria-hidden="true" className="mt-px shrink-0" />
          {message}
        </p>
      )}
    </div>
  );
}
