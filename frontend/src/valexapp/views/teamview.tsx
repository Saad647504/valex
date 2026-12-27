'use client';

import { useEffect, useRef, useState } from 'react';
import { useDemoState, useDemoStore, type Role } from '@/data';
import ConfirmDialog, { type ConfirmDialogHandle } from '../board/confirmdialog';
import { say } from '../board/toast';
import NoProjectState from './noprojectstate';

function plural(n: number, w: string): string {
  return `${n} ${w}${n === 1 ? '' : 's'}`;
}

export default function TeamView({ hidden }: { hidden?: boolean }) {
  const state = useDemoState();
  const store = useDemoStore();
  const confirmRef = useRef<ConfirmDialogHandle>(null);
  const project = state.projects[state.activeProjectIndex];
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('Member');

  useEffect(() => {
    if (!hidden) document.title = 'Team – Valex';
  }, [hidden]);

  // An Admin role, not ownership, is what lets someone manage a project -
  // an owner just always holds that role too (set in mapProject()).
  const myRole = project?.roles.DU ?? 'Member';
  const admin = myRole === 'Admin';

  function personName(w: string): string {
    return w === 'DU' ? 'You' : state.people[w]?.name ?? w;
  }

  function changeRole(w: string, r: Role) {
    store.setRole(state.activeProjectIndex, w, r);
    say(`${personName(w)} is now ${r === 'Admin' ? 'an' : 'a'} ${r.toLowerCase()}`);
  }

  function remove(w: string) {
    confirmRef.current?.open({
      heading: `Remove ${personName(w)}?`,
      body: 'Their tasks stay on the board and go to you.',
      confirmLabel: 'Remove',
      onConfirm: () => {
        store.removePerson(state.activeProjectIndex, w);
        say(`${personName(w)} was removed`);
      },
    });
  }

  function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    const v = email.trim();
    if (!v) return;
    if (project.invites.some((inv) => inv[0] === v)) {
      say('Already invited');
      return;
    }
    store.invite(state.activeProjectIndex, v, role);
    setEmail('');
    setRole('Member');
    say('Invite sent - they need to accept it before they join');
  }

  // No email service (BUILD.md point 6) - the link itself is the only
  // way the invite reaches anyone, so it's offered right after sending,
  // never alongside a claim that an email went out.
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  useEffect(() => {
    if (!state.lastInviteLink || state.lastInviteLink === copiedLink) return;
    setCopiedLink(null);
  }, [state.lastInviteLink, copiedLink]);

  // Every app page mounts unconditionally (see shell.tsx) - a brand new
  // real account genuinely has zero projects until it creates one, so
  // this (like BoardView already did) has to tolerate that rather than
  // dereference a project that doesn't exist yet. Placed after every
  // hook above, never before - an early return earlier than this would
  // make this component call a different number of hooks depending on
  // whether a project exists yet, which is exactly what broke it before.
  if (!project) return <NoProjectState pageId="p-team" hidden={hidden} />;

  function copyInviteLink() {
    if (!state.lastInviteLink) return;
    navigator.clipboard
      ?.writeText(state.lastInviteLink)
      .then(() => {
        setCopiedLink(state.lastInviteLink);
        say('Invite link copied');
      })
      .catch(() => say("Couldn't copy - here's the link: " + state.lastInviteLink));
  }

  return (
    <section className="page" id="p-team" hidden={hidden}>
      <header>
        <div>
          <h1>Team</h1>
          <p>
            {project.who.length} {project.who.length === 1 ? 'person' : 'people'} on {project.name}
          </p>
        </div>
      </header>
      <div className="tm2">
        <div className="ppl">
          {project.who.map((w) => {
            const open = project.tasks.filter((k) => k.w === w && k.c < 2).length;
            const roleLabel = project.roles[w] ?? 'Member';
            return (
              <div className="pr" key={w}>
                <span className="av" style={{ background: w === 'DU' ? state.me.color : state.people[w]?.color ?? '#e2d3bd' }}>
                  {w === 'DU' ? state.me.initials : w}
                </span>
                <div>
                  <b>{personName(w)}</b>
                  <small>{plural(open, 'open task')}</small>
                </div>
                {w === 'DU' || !admin ? (
                  <span className="ro">{roleLabel}</span>
                ) : (
                  <>
                    <select
                      aria-label={`Role for ${personName(w)}`}
                      value={roleLabel}
                      onChange={(e) => changeRole(w, e.target.value as Role)}
                    >
                      {(['Admin', 'Member', 'Viewer'] as Role[]).map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                    <button className="lk" onClick={() => remove(w)}>
                      Remove
                    </button>
                  </>
                )}
              </div>
            );
          })}
          {project.invites.map(([inviteEmail, inviteRole]) => (
            <div className="pr pend" key={inviteEmail}>
              <span className="av">?</span>
              <div>
                <b>{inviteEmail}</b>
                <small>Invited as {inviteRole}, not accepted yet</small>
              </div>
              <button className="lk" onClick={() => store.cancelInvite(state.activeProjectIndex, inviteEmail)}>
                Cancel
              </button>
            </div>
          ))}
        </div>
        {admin ? (
          <form className="inv" onSubmit={sendInvite}>
            <h2>Invite someone</h2>
            <label>
              Email
              <input type="email" required placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              Role
              <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option>Member</option>
                <option>Admin</option>
                <option>Viewer</option>
              </select>
            </label>
            <p>Admins manage people. Members edit tasks. Viewers can only look.</p>
            <button className="yb">Send invite</button>
            {state.lastInviteLink && (
              <p className="or">
                No email was sent.{' '}
                <button type="button" className="lk k2" onClick={copyInviteLink}>
                  {copiedLink === state.lastInviteLink ? 'Copied' : 'Copy invite link'}
                </button>
              </p>
            )}
          </form>
        ) : (
          <div className="inv">
            <h2>You&rsquo;re {myRole === 'Viewer' ? 'a viewer' : 'a member'} here</h2>
            <p>Only admins can invite people or change roles on this project.</p>
          </div>
        )}
      </div>
      <ConfirmDialog ref={confirmRef} />
    </section>
  );
}
