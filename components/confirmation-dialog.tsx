'use client';

import { useEffect, useRef } from 'react';

interface ConfirmationDialogProps {
  title: string;
  message: string;
  confirmLabel?:string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmationDialog({ title, message, onCancel, onConfirm, confirmLabel='Delete' }: ConfirmationDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement as HTMLElement | null;

    // Native modal behavior keeps background controls out of the focus order.
    if (!dialog.open) dialog.showModal();
    cancelRef.current?.focus();

    return () => {
      if (dialog.open) dialog.close();
      const returnTarget = previousFocus?.isConnected
        ? previousFocus
        : document.getElementById('workspace-content');
      returnTarget?.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="workspace-confirmation"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-description"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <div className="p-6">
        <p className="text-sm uppercase tracking-[0.28em] text-gam-peach">Confirm Action</p>
        <h2 id="confirm-title" className="mt-2 text-xl font-semibold text-gam-blue">{title}</h2>
        <p id="confirm-description" className="mt-3 text-sm text-gam-blue/65">{message}</p>
        <div className="mt-6 flex justify-end gap-3">
          <button ref={cancelRef} type="button" onClick={onCancel} className="rounded-xl border border-gam-blue/10 bg-white/70 px-4 py-2 text-sm text-gam-blue/70">Cancel</button>
          <button type="button" onClick={onConfirm} className="rounded-xl border border-red-500/30 bg-red-500/15 px-4 py-2 text-sm font-semibold text-red-100">{confirmLabel}</button>
        </div>
      </div>
    </dialog>
  );
}
