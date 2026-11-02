'use client';

import { useEffect, useRef, type KeyboardEvent } from 'react';

// UI-only cancellation. The caller clears its draft; no data action is invoked.
export function useWaitingEditorCancel(editingId: string | null, dismiss: () => void) {
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const subjectRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingId) subjectRef.current?.focus();
  }, [editingId]);

  function cancel() {
    dismiss();
    const target = openerRef.current?.isConnected
      ? openerRef.current
      : document.getElementById('matter-workspace-title') ?? document.getElementById('workspace-content');
    target?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!editingId || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  }

  return { openerRef, subjectRef, cancel, onKeyDown };
}
