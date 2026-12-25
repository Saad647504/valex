'use client';

import { useEffect, useRef, useState } from 'react';
import { useDemoState, useDemoStore, type Settings } from '@/data';
import { useAppRouter } from '../router/useapprouter';
import ConfirmDialog, { type ConfirmDialogHandle } from '../board/confirmdialog';
import { say } from '../board/toast';

const SWATCHES = ['#c9b2e6', '#fdd257', '#b9dcb4', '#f3b9a0', '#f7bccb', '#9cc3d6'];
const DESK_THEMES: [Settings['deskTheme'], string, string][] = [
  ['A', 'Lamplight', 'c1'],
  ['B', 'Big type', 'c2'],
  ['C', 'Living desk', 'c3'],
];
const TABS = ['Profile', 'Security', 'Preferences', 'Account'] as const;
type Tab = (typeof TABS)[number];

function ProfileTab() {
  const state = useDemoState();
  const store = useDemoStore();
  const [color, setColor] = useState(state.me.color);
  const [first, setFirst] = useState(state.me.first);
  const [last, setLast] = useState(state.me.last);
  const [username, setUsername] = useState(state.me.username);
  const [email, setEmail] = useState(state.me.email);

  function submit() {
    const f = first.trim() || state.me.first;
    const l = last.trim();
    const u = username.trim() || state.me.username;
    const em = email.trim() || state.me.email;
    const initials = ((f[0] || '') + (l[0] || '')).toUpperCase();
    store.saveProfile({ first: f, last: l, username: u, email: em, color, initials });
    say('Saved');
  }

  return (
    <>
      <h2>Your profile</h2>
      <div className="mey">
        <span className="av" style={{ background: color }}>
          {((first[0] || '') + (last[0] || '')).toUpperCase()}
        </span>
        <div className="sw">
          {SWATCHES.map((c) => (
            <button key={c} type="button" style={{ background: c }} aria-label="Avatar color" aria-pressed={c === color} onClick={() => setColor(c)} />
          ))}
        </div>
      </div>
      <div className="g2">
        <label>
          First name
          <input value={first} maxLength={30} onChange={(e) => setFirst(e.target.value)} />
        </label>
        <label>
          Last name
          <input value={last} maxLength={30} onChange={(e) => setLast(e.target.value)} />
        </label>
        <label>
          Username
          <input value={username} maxLength={30} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
      </div>
      <button className="yb" type="button" onClick={submit}>
        Save changes
      </button>
    </>
  );
}

function SecurityTab() {
  return (
    <>
      <h2>Password</h2>
      <p>Demo accounts have no password. Sign up to set one.</p>
      <button className="yb" type="button" data-login="">
        Create an account
      </button>
    </>
  );
}

function PreferencesTab() {
  const state = useDemoState();
  const store = useDemoStore();

  return (
    <>
      <h2>Your desk</h2>
      <p>This is what you see when you go back to the desk.</p>
      <div className="dsk">
        {DESK_THEMES.map(([k, name, cls]) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === state.settings.deskTheme}
            onClick={() => {
              store.setDeskTheme(k);
              say(`${name} it is`);
            }}
          >
            <i className={cls}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/valex/c/i-desk.webp" alt="" loading="lazy" />
            </i>
            {name}
          </button>
        ))}
      </div>
      <h2>Motion</h2>
      <label className="ch2">
        <input type="checkbox" checked={state.settings.reducedMotion} onChange={(e) => store.setReducedMotion(e.target.checked)} />
        Keep movement to a minimum
      </label>
    </>
  );
}

function AccountTab({ confirmRef }: { confirmRef: React.RefObject<ConfirmDialogHandle> }) {
  const store = useDemoStore();
  const { navigate } = useAppRouter();

  function signOut() {
    store.setSignedIn(false);
    navigate('/');
  }

  return (
    <>
      <h2>You&rsquo;re in the demo</h2>
      <p>Everything you change here is yours alone. Your demo is saved in this browser.</p>
      <button className="yb" type="button" data-login="">
        Create an account
      </button>
      <h2 className="dz">Reset demo</h2>
      <p>Puts everything back the way it started.</p>
      <button
        className="lk k2"
        type="button"
        onClick={() =>
          confirmRef.current?.open({
            heading: 'Reset the demo?',
            body: 'Your projects, tasks, notes and focus history go back to how they started.',
            confirmLabel: 'Reset',
            onConfirm: () => {
              store.resetDemo();
              say('Demo reset');
            },
          })
        }
      >
        Reset demo
      </button>
      <h2 className="dz">Sign out</h2>
      <p>You go back to the desk.</p>
      <button className="lk k2" type="button" onClick={signOut}>
        Sign out
      </button>
      <h2 className="dz">Delete account</h2>
      <p>This removes your projects, tasks, notes and focus history for good.</p>
      <button
        className="lk k2 redt"
        type="button"
        onClick={() =>
          confirmRef.current?.open({
            heading: 'Delete your account?',
            body: 'Everything goes with it. This can\u2019t be undone.',
            confirmLabel: 'Delete',
            onConfirm: () => {
              signOut();
              say('In this demo nothing was deleted');
            },
          })
        }
      >
        Delete my account
      </button>
    </>
  );
}

export default function SettingsView({ hidden }: { hidden?: boolean }) {
  const [tab, setTab] = useState<Tab>('Profile');
  const confirmRef = useRef<ConfirmDialogHandle>(null);

  useEffect(() => {
    if (!hidden) document.title = 'Settings – Valex';
  }, [hidden]);

  return (
    <section className="page" id="p-settings" hidden={hidden}>
      <header>
        <div>
          <h1>Settings</h1>
        </div>
      </header>
      <div className="st">
        <div className="stt" role="tablist">
          {TABS.map((k) => (
            <button key={k} role="tab" aria-selected={k === tab} onClick={() => setTab(k)}>
              {k}
            </button>
          ))}
        </div>
        <form className="paper" onSubmit={(e) => e.preventDefault()}>
          {tab === 'Profile' && <ProfileTab />}
          {tab === 'Security' && <SecurityTab />}
          {tab === 'Preferences' && <PreferencesTab />}
          {tab === 'Account' && <AccountTab confirmRef={confirmRef} />}
        </form>
      </div>
      <ConfirmDialog ref={confirmRef} />
    </section>
  );
}
