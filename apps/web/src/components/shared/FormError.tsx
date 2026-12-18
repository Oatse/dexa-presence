import { CircleAlert } from 'lucide-react';

/** Form-level error: always mounted so screen readers announce changes. */
export function FormError({ message }: { message?: string }) {
  return (
    <div aria-live="polite">
      {message && (
        <p className="flex items-start gap-2 rounded-lg border border-border bg-canvas p-3 text-sm">
          <CircleAlert
            size={18}
            aria-hidden="true"
            className="mt-0.5 shrink-0"
          />
          {message}
        </p>
      )}
    </div>
  );
}
