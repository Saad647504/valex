'use client';

import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';

export interface ConfirmDialogHandle {
  open(opts: { heading: string; body: string; confirmLabel: string; onConfirm: () => void }): void;
}

interface ConfirmState {
  heading: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
}

/** The small "Delete this task?" style confirm, ported from the preview's ask2() in extra.js. */
const ConfirmDialog = forwardRef<ConfirmDialogHandle>(function ConfirmDialog(_props, ref) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<ConfirmState>({ heading: '', body: '', confirmLabel: '', onConfirm: () => {} });

  useImperativeHandle(ref, () => ({
    open(opts) {
      setState(opts);
      dialogRef.current?.showModal();
    },
  }));

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onClick = (e: MouseEvent) => {
      if (e.target === dialog) dialog.close('');
    };
    const onClose = () => {
      if (dialog.returnValue === 'y') state.onConfirm();
      dialog.returnValue = '';
    };
    dialog.addEventListener('click', onClick);
    dialog.addEventListener('close', onClose);
    return () => {
      dialog.removeEventListener('click', onClick);
      dialog.removeEventListener('close', onClose);
    };
  }, [state]);

  return (
    <dialog ref={dialogRef} className="slipd">
      <form method="dialog">
        <h2>{state.heading}</h2>
        <p>{state.body}</p>
        <div className="f">
          <button className="yb red" value="y">
            {state.confirmLabel}
          </button>
          <button className="lk k2" value="">
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
});

export default ConfirmDialog;
