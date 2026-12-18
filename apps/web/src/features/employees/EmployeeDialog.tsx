import { useEffect, useId, useRef, type ReactNode } from 'react';

export function EmployeeDialog({
  title,
  pending = false,
  onClose,
  children,
}: {
  title: string;
  pending?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      // React may detach the dialog before native focus restoration runs.
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-busy={pending}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl bg-surface p-5 shadow-sm backdrop:bg-zinc-950/60"
    >
      <h2 id={titleId} className="mb-5 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  );
}

export const selectClass =
  'min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-text shadow-xs aria-invalid:border-warning-strong sm:text-sm';
