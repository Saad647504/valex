'use client';

import { flushSync } from 'react-dom';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useAuth } from '@/data/auth';
import { getDemoStore } from '@/data/store';
import type { DemoState } from '@/data/types';
import { migrateDemoProjects } from '@/data/migratedemo';
import { SLOW_REQUEST_EVENT, type SlowRequestDetail } from '@/lib/api';
import { useAppRouter } from '../router/useapprouter';
import { CloseIcon } from './icons';

export interface LoginDialogHandle {
  open(signup: boolean, reason?: string): void;
}

function errorMessage(err: unknown): string {
  const anyErr = err as { body?: { error?: string }; message?: string } | null;
  return anyErr?.body?.error || anyErr?.message || 'Something went wrong. Try again.';
}

function plural(n: number): string {
  return `${n} project${n === 1 ? '' : 's'}`;
}

/** The "log in, on a page from the same notebook" dialog, ported from login() in extra.js. */
const LoginDialog = forwardRef<LoginDialogHandle>(function LoginDialog(_props, ref) {
  const { route, navigate } = useAppRouter();
  const { login, register } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [signup, setSignup] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // If this takes longer than 3 seconds, say so and offer the demo
  // meanwhile - nobody should just see a frozen button.
  const [slow, setSlow] = useState(false);
  // Ask, once, whether to bring the demo's projects into the new
  // account - but never its sample people.
  const [demoToMigrate, setDemoToMigrate] = useState<DemoState | null>(null);
  const [migrating, setMigrating] = useState(false);
  // A session that really ended opens this dialog itself, with why -
  // set only by that path, cleared on every other open so a stale
  // reason never lingers into an unrelated login.
  const [sessionReason, setSessionReason] = useState('');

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
    open(up, reason) {
      // Draw the right card (log in or sign up) before it opens, so its first field is there to focus.
      flushSync(() => {
        setSignup(up);
        setError('');
        setBusy(false);
        setDemoToMigrate(null);
        setSessionReason(reason || '');
      });
      dialogRef.current?.showModal();
      // Start in the first field, not on the close button. Not on phones, where it would pop the keyboard open.
      if (!window.matchMedia('(pointer: coarse)').matches) dialogRef.current?.querySelector('input')?.focus();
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
        // Captured before register() swaps the dispatcher over to the
        // server store - this is the only chance to see the demo's data.
        const demoSnapshot = getDemoStore().getSnapshot();
        const firstName = String(data.get('firstName') || '').trim();
        const lastName = String(data.get('lastName') || '').trim();
        await register({ firstName, lastName, email, password });
        form.reset();
        if (demoSnapshot.signedIn) {
          setDemoToMigrate(demoSnapshot);
          return;
        }
      } else {
        await login(email, password);
        form.reset();
      }
      goToApp();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function bringDemoAlong() {
    if (!demoToMigrate) return;
    setMigrating(true);
    try {
      await migrateDemoProjects(demoToMigrate);
    } finally {
      setMigrating(false);
      goToApp();
      window.location.reload();
    }
  }

  function startFresh() {
    goToApp();
  }

  if (demoToMigrate) {
    return (
      <dialog ref={dialogRef} id="lg" aria-label="Bring your demo along?" onClick={(e) => e.target === dialogRef.current && close()}>
        <div className="book2">
          <button type="button" className="x" aria-label="Close" onClick={close}>
            <CloseIcon />
          </button>
          <h2>Bring your demo along?</h2>
          <p>
            You were trying out {plural(demoToMigrate.projects.length)} in this browser. Add{' '}
            {demoToMigrate.projects.length === 1 ? 'it' : 'them'} to your new account? The people in the demo stay
            behind - only your tasks come along, assigned to you.
          </p>
          <button className="yb" onClick={bringDemoAlong} disabled={migrating}>
            {migrating ? 'Adding your projects…' : `Bring ${demoToMigrate.projects.length === 1 ? 'it' : 'them'} along`}
          </button>
          <p className="or">
            <button type="button" className="lk k2" onClick={startFresh} disabled={migrating}>
              Start fresh instead
            </button>
          </p>
        </div>
      </dialog>
    );
  }

  return (
    <dialog ref={dialogRef} id="lg" aria-label="Log in" onClick={(e) => e.target === dialogRef.current && close()}>
      <form className="book2" onSubmit={submit}>
        <button type="button" className="x" aria-label="Close" onClick={close}>
          <CloseIcon />
        </button>
        <h2>{signup ? 'Start your desk.' : 'Welcome back.'}</h2>
        {sessionReason && (
          <p className="er" role="alert">
            {sessionReason}
          </p>
        )}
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
          Just looking? <button type="button" className="lk k2" onClick={goToApp}>Try the demo</button>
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
