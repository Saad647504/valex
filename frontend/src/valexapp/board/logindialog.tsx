'use client';

import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { useAppRouter } from '../router/useapprouter';
import { CloseIcon } from './icons';

export interface LoginDialogHandle {
  open(signup: boolean): void;
}

/** The "log in, on a page from the same notebook" dialog, ported from login() in extra.js. */
const LoginDialog = forwardRef<LoginDialogHandle>(function LoginDialog(_props, ref) {
  const { route, navigate } = useAppRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [signup, setSignup] = useState(true);
  const [error, setError] = useState('');

  useImperativeHandle(ref, () => ({
    open(up) {
      setSignup(up);
      setError('');
      dialogRef.current?.showModal();
    },
  }));

  function close() {
    dialogRef.current?.close();
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.currentTarget.reset();
    setError('This is a demo, so accounts are off. Try the demo instead.');
  }

  return (
    <dialog ref={dialogRef} id="lg" aria-label="Log in" onClick={(e) => e.target === dialogRef.current && close()}>
      <form className="book2" onSubmit={submit}>
        <button type="button" className="x" aria-label="Close" onClick={close}>
          <CloseIcon />
        </button>
        <h2>{signup ? 'Start your desk.' : 'Welcome back.'}</h2>
        {signup && (
          <div className="g2">
            <label>
              First name
              <input required autoComplete="given-name" />
            </label>
            <label>
              Last name
              <input required autoComplete="family-name" />
            </label>
          </div>
        )}
        <label>
          Email
          <input type="email" required autoComplete="email" />
        </label>
        <label>
          Password
          <input type="password" required minLength={8} autoComplete={signup ? 'new-password' : 'current-password'} />
        </label>
        <p className="er" role="alert">
          {error}
        </p>
        <button className="yb">{signup ? 'Create account' : 'Log in'}</button>
        <p className="or">
          Just looking?{' '}
          <button
            type="button"
            className="lk k2 dm"
            onClick={() => {
              close();
              if (route.view === 'desk') navigate('/app/board');
            }}
          >
            Try the demo
          </button>
        </p>
        <p className="or">
          {signup ? 'Already have an account?' : 'New here?'}{' '}
          <button type="button" className="lk k2 sw2" onClick={() => setSignup((v) => !v)}>
            {signup ? 'Log in' : 'Create an account'}
          </button>
        </p>
      </form>
    </dialog>
  );
});

export default LoginDialog;
