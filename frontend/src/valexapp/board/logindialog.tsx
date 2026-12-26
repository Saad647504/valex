'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useAuth } from '@/data/auth';
import { SLOW_REQUEST_EVENT, type SlowRequestDetail } from '@/lib/api';
import { useAppRouter } from '../router/useapprouter';
import { CloseIcon } from './icons';

export interface LoginDialogHandle {
  open(signup: boolean): void;
}

function errorMessage(err: unknown): string {
  const anyErr = err as { body?: { error?: string }; message?: string } | null;
  return anyErr?.body?.error || anyErr?.message || 'Something went wrong. Try again.';
}

/** The "log in, on a page from the same notebook" dialog, ported from login() in extra.js. */
const LoginDialog = forwardRef<LoginDialogHandle>(function LoginDialog(_props, ref) {
  const { route, navigate } = useAppRouter();
  const { login, register } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [signup, setSignup] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // BUILD.md point 3: if this takes longer than 3 seconds, say so and
  // offer the demo meanwhile - nobody should just see a frozen button.
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<SlowRequestDetail>).detail;
      setSlow(!!detail?.slow);
    };
    window.addEventListener(SLOW_REQUEST_EVENT, handler);
    return () => window.removeEventListener(SLOW_REQUEST_EVENT, handler);
  }, [busy]);

  useImperativeHandle(ref, () => ({
    open(up) {
      setSignup(up);
      setError('');
      setBusy(false);
      dialogRef.current?.showModal();
    },
  }));

  function close() {
    dialogRef.current?.close();
  }

  function goToApp() {
    close();
    if (route.view === 'desk') navigate('/app/board');
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const email = String(data.get('email') || '').trim();
    const password = String(data.get('password') || '');
    setError('');
    setBusy(true);
    try {
      if (signup) {
        const firstName = String(data.get('firstName') || '').trim();
        const lastName = String(data.get('lastName') || '').trim();
        await register({ firstName, lastName, email, password });
      } else {
        await login(email, password);
      }
      form.reset();
      goToApp();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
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
              <input name="firstName" required autoComplete="given-name" disabled={busy} />
            </label>
            <label>
              Last name
              <input name="lastName" required autoComplete="family-name" disabled={busy} />
            </label>
          </div>
        )}
        <label>
          Email
          <input name="email" type="email" required autoComplete="email" disabled={busy} />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete={signup ? 'new-password' : 'current-password'}
            disabled={busy}
          />
        </label>
        <p className="er" role="alert">
          {error}
        </p>
        {slow && (
          <p className="er" role="status">
            Waking up the server. This can take up to a minute.{' '}
            <button type="button" className="lk k2" onClick={goToApp}>
              Try the demo meanwhile
            </button>
          </p>
        )}
        <button className="yb" disabled={busy}>
          {busy ? (signup ? 'Creating account…' : 'Logging in…') : signup ? 'Create account' : 'Log in'}
        </button>
        <p className="or">
          Just looking? <button type="button" className="lk k2 dm" onClick={goToApp}>Try the demo</button>
        </p>
        <p className="or">
          {signup ? 'Already have an account?' : 'New here?'}{' '}
          <button type="button" className="lk k2 sw2" onClick={() => setSignup((v) => !v)} disabled={busy}>
            {signup ? 'Log in' : 'Create an account'}
          </button>
        </p>
      </form>
    </dialog>
  );
});

export default LoginDialog;
