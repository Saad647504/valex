'use client';

import { useEffect, useRef, useState } from 'react';
import { useDemoState, useDemoStore, type Profile, type Settings } from '@/data';
import { useAuth } from '@/data/auth';
import { getServerStore } from '@/data/serverstore';
import { peekPendingGithubCallback, takePendingGithubCallback } from '@/data/githubCallbackBus';
import { setAuthToken, userAPI, githubAPI } from '@/lib/api';
import { useAppRouter } from '../router/useapprouter';
import ConfirmDialog, { type ConfirmDialogHandle } from '../board/confirmdialog';
import { say } from '../board/toast';

function errorMessage(err: unknown): string {
  const anyErr = err as { body?: { error?: string; message?: string }; message?: string } | null;
  // .message is the human-readable text whenever the body carries both
  // (WrongPasswordError's {error: 'WRONG_PASSWORD', message: '...'}) -
  // .error alone is every older route's plain {error: text} shape.
  return anyErr?.body?.message || anyErr?.body?.error || anyErr?.message || 'Something went wrong. Try again.';
}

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
  const { status } = useAuth();
  // state.me starts out as whichever store's placeholder (demo's, or the
  // real store's own pre-load default) is active for this one first
  // render (see data/index.ts) - copying it into useState only once, right
  // here, would freeze the form on that placeholder forever, since no
  // later change to state.me itself would ever touch these local copies
  // again. Synced once instead, the first time the real data has actually
  // loaded, and never again after that - so it still never overwrites
  // anything the person has already typed into the form meanwhile.
  //
  // For a signed-in person, useDemoState() itself still renders the
  // demo store for one tick before swapping to the real one (data/index.ts'
  // own SSR-safety rule) - loadStatus alone can't tell that apart from the
  // real account genuinely being loaded, since DemoState never sets
  // loadStatus at all (always undefined, same as "done loading"). status
  // from useAuth() is what actually knows which store is live right now.
  const loaded = status === 'authenticated' ? state.loadStatus === 'loaded' : status !== 'loading';
  // Which store the form was filled from. Signing in swaps the store while this page is already mounted, so the form has to fill again then.
  const syncedRef = useRef<typeof store | null>(null);
  const [color, setColor] = useState(state.me.color);
  const [first, setFirst] = useState(loaded ? state.me.first : '');
  const [last, setLast] = useState(loaded ? state.me.last : '');
  const [username, setUsername] = useState(loaded ? state.me.username : '');
  const [email, setEmail] = useState(loaded ? state.me.email : '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loaded || syncedRef.current === store) return;
    syncedRef.current = store;
    setColor(state.me.color);
    setFirst(state.me.first);
    setLast(state.me.last);
    setUsername(state.me.username);
    setEmail(state.me.email);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, store]);

  const emailChanged = loaded && email.trim().toLowerCase() !== state.me.email.toLowerCase();

  async function submit() {
    const f = first.trim() || state.me.first;
    const l = last.trim();
    const u = username.trim() || state.me.username;
    const em = email.trim() || state.me.email;
    const initials = ((f[0] || '') + (l[0] || '')).toUpperCase();
    // Only what actually changed - never resend fields the person never
    // touched (and never a blank currentPassword when the email didn't
    // change, which the server would otherwise have no reason to ask for).
    const patch: Partial<Profile> = {};
    if (f !== state.me.first) patch.first = f;
    if (l !== state.me.last) patch.last = l;
    if (u !== state.me.username) patch.username = u;
    if (em !== state.me.email) patch.email = em;
    if (color !== state.me.color) patch.color = color;
    if (Object.keys(patch).length === 0) return;
    patch.initials = initials;

    setSaving(true);
    // saveProfile() already toasts the real reason on failure (wrong
    // password, a taken username/email, or anything else) and rolls the
    // optimistic update back - null here just means "say nothing more".
    const result = await store.saveProfile(patch, emailChanged ? currentPassword : undefined);
    setSaving(false);
    if (result) {
      setCurrentPassword('');
      say('Saved');
    }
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
          <input value={first} maxLength={30} onChange={(e) => setFirst(e.target.value)} disabled={!loaded} />
        </label>
        <label>
          Last name
          <input value={last} maxLength={30} onChange={(e) => setLast(e.target.value)} disabled={!loaded} />
        </label>
        <label>
          Username
          <input value={username} maxLength={30} onChange={(e) => setUsername(e.target.value)} disabled={!loaded} />
        </label>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!loaded} />
        </label>
        {emailChanged && (
          <label>
            Current password
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={!loaded}
            />
          </label>
        )}
      </div>
      <button className="yb" type="button" onClick={submit} disabled={!loaded || saving || (emailChanged && !currentPassword)}>
        {saving ? 'Saving…' : 'Save changes'}
      </button>
    </>
  );
}

function SecurityTab() {
  const { status } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (status !== 'authenticated') {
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

  async function submit() {
    setError('');
    setBusy(true);
    try {
      const response = await userAPI.updatePassword({ currentPassword: current, newPassword: next });
      // The server issues a new token - the old one stops working the
      // instant passwordChangedAt moves (backend/src/routes/users.routes.ts),
      // so without this, the very next request or socket reconnect would
      // throw this same person out again, no sign-out ever asked for.
      if (response?.token) {
        setAuthToken(response.token);
        getServerStore().reconnectSocket();
      }
      setCurrent('');
      setNext('');
      say('Password changed');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2>Password</h2>
      <div className="g2">
        <label>
          Current password
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} disabled={busy} />
        </label>
        <label>
          New password
          <input type="password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} disabled={busy} />
        </label>
      </div>
      <p className="er" role="alert">
        {error}
      </p>
      <button className="yb" type="button" onClick={submit} disabled={busy || !current || next.length < 8}>
        {busy ? 'Changing…' : 'Change password'}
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

function GithubLinkSection({
  link,
  setLink,
}: {
  link: { linked: boolean; githubLogin?: string } | null;
  setLink: (link: { linked: boolean; githubLogin?: string }) => void;
}) {
  const state = useDemoState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Hidden entirely once the server says no GitHub App is configured,
  // same gate as the board's own Connect GitHub button.
  if (state.githubEnabled === false) return null;

  async function startLink() {
    setBusy(true);
    setError('');
    try {
      const { authorizeUrl } = await githubAPI.linkAccountStart();
      window.location.href = authorizeUrl;
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  async function unlink() {
    setBusy(true);
    setError('');
    try {
      await githubAPI.unlinkAccount();
      setLink({ linked: false });
      say('Unlinked');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2 className="dz">GitHub</h2>
      {link?.linked ? (
        <>
          <p>
            Linked to <b>@{link.githubLogin}</b>. Commits you make there are matched to you here.
          </p>
          <button className="lk k2" type="button" onClick={unlink} disabled={busy}>
            {busy ? 'Unlinking…' : 'Unlink GitHub'}
          </button>
        </>
      ) : (
        <>
          <p>Link your GitHub account so commits you make are matched to you, not just your email.</p>
          <button className="lk k2" type="button" onClick={startLink} disabled={busy || link === null}>
            {busy ? 'Redirecting…' : 'Link your GitHub account'}
          </button>
        </>
      )}
      <p className="er" role="alert">
        {error}
      </p>
    </>
  );
}

function RealAccountTab({
  confirmRef,
  githubLink,
  setGithubLink,
}: {
  confirmRef: React.RefObject<ConfirmDialogHandle>;
  githubLink: { linked: boolean; githubLogin?: string } | null;
  setGithubLink: (link: { linked: boolean; githubLogin?: string }) => void;
}) {
  const state = useDemoState();
  const { user, logout } = useAuth();
  const { navigate } = useAppRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function signOut() {
    logout();
    navigate('/');
  }

  const sharedOwned = state.projects.filter((p) => p.own && p.who.length > 1);

  function openDeleteConfirm() {
    const warning =
      sharedOwned.length > 0
        ? `You own ${sharedOwned.length} project${sharedOwned.length === 1 ? '' : 's'} with other people on ${
            sharedOwned.length === 1 ? 'it' : 'them'
          } (${sharedOwned.map((p) => p.name).join(', ')}). Deleting your account deletes ${
            sharedOwned.length === 1 ? 'that project' : 'those projects'
          } for everyone - tasks, comments and all. This can't be undone.`
        : "Everything goes with it. This can't be undone.";
    confirmRef.current?.open({
      heading: 'Delete your account?',
      body: `${warning}\n\nEnter your password to confirm.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        if (!password) {
          setError('Enter your password to delete your account.');
          return;
        }
        setBusy(true);
        setError('');
        try {
          await userAPI.deleteAccount(password);
          signOut();
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      },
    });
  }

  return (
    <>
      <h2>You&rsquo;re signed in as {user?.email}</h2>
      <p>Your projects are saved to your account, not this browser.</p>
      <GithubLinkSection link={githubLink} setLink={setGithubLink} />
      <h2 className="dz">Sign out</h2>
      <p>You go back to the desk.</p>
      <button className="lk k2" type="button" onClick={signOut}>
        Sign out
      </button>
      <h2 className="dz">Delete account</h2>
      <p>This removes your projects, tasks, notes and focus history for good.</p>
      <label>
        Password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
      </label>
      <p className="er" role="alert">
        {error}
      </p>
      <button className="lk k2 redt" type="button" onClick={openDeleteConfirm} disabled={busy}>
        Delete my account
      </button>
    </>
  );
}

function DemoAccountTab({ confirmRef }: { confirmRef: React.RefObject<ConfirmDialogHandle> }) {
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

function AccountTab({
  confirmRef,
  githubLink,
  setGithubLink,
}: {
  confirmRef: React.RefObject<ConfirmDialogHandle>;
  githubLink: { linked: boolean; githubLogin?: string } | null;
  setGithubLink: (link: { linked: boolean; githubLogin?: string }) => void;
}) {
  const { status } = useAuth();
  return status === 'authenticated' ? (
    <RealAccountTab confirmRef={confirmRef} githubLink={githubLink} setGithubLink={setGithubLink} />
  ) : (
    <DemoAccountTab confirmRef={confirmRef} />
  );
}

export default function SettingsView({ hidden }: { hidden?: boolean }) {
  const [tab, setTab] = useState<Tab>('Profile');
  const confirmRef = useRef<ConfirmDialogHandle>(null);
  const { status } = useAuth();
  const [githubLink, setGithubLink] = useState<{ linked: boolean; githubLogin?: string } | null>(null);

  useEffect(() => {
    if (!hidden) document.title = 'Settings – Valex';
  }, [hidden]);

  // GitHub's one fixed callback page (/app/github) already resolved the
  // code/state server-side and navigated here - this picks up its result
  // from the handoff bus, if it's actually meant for the account link
  // rather than a project connect. `peek` first, since BoardView's own
  // effect is reading the same bus and a result meant for it has to be
  // left alone here. A freshly
  // linked result is applied directly instead of falling through to the
  // GET below, which raced it: both fire from the same [status] effect
  // on the same mount, and a GET sent moments before the OAuth round
  // trip finished could resolve after this one and clobber it with the
  // stale "not linked yet" status.
  useEffect(() => {
    if (status !== 'authenticated') return;
    const pending = peekPendingGithubCallback();
    if (pending?.kind === 'account') {
      takePendingGithubCallback();
      setTab('Account');
      if (pending.result.status === 'linked') {
        setGithubLink({ linked: true, githubLogin: pending.result.githubLogin });
        say(`Linked to @${pending.result.githubLogin}`);
        return;
      }
      say(pending.result.message);
    } else if (pending?.kind === 'cancelled' && pending.projectKey === null) {
      takePendingGithubCallback();
      setTab('Account');
      say('You cancelled linking your GitHub account.');
    }
    githubAPI.getAccountLink().then(setGithubLink).catch(() => {});
  }, [status]);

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
          {tab === 'Account' && <AccountTab confirmRef={confirmRef} githubLink={githubLink} setGithubLink={setGithubLink} />}
        </form>
      </div>
      <ConfirmDialog ref={confirmRef} />
    </section>
  );
}
