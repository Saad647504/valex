'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/data/auth';
import { teamAPI } from '@/lib/api';
import { useAppRouter } from '../router/useapprouter';

interface Preview {
  email: string;
  role: string;
  projectName: string;
  inviterName: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
}

function errorMessage(err: unknown): string {
  const anyErr = err as { body?: { error?: string }; message?: string } | null;
  return anyErr?.body?.error || anyErr?.message || "That didn't work. Try again.";
}

/** Previewing and accepting/declining an invite link - BUILD.md point 6: there's no email service, so this is the only way a "Copy invite link" ever gets used. */
export default function InviteView({ token }: { token: string }) {
  const { navigate } = useAppRouter();
  const { status, user } = useAuth();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [resolution, setResolution] = useState<'' | 'accepted' | 'declined'>('');

  useEffect(() => {
    document.title = 'Invite – Valex';
  }, []);

  useEffect(() => {
    teamAPI
      .getInvitationPreview(token)
      .then((p: Preview) => setPreview(p))
      .catch((err: unknown) => setLoadError(errorMessage(err)));
  }, [token]);

  async function accept() {
    setBusy(true);
    setActionError('');
    try {
      await teamAPI.acceptInvitationByToken(token);
      setResolution('accepted');
      window.location.href = '/app/board';
    } catch (err) {
      setActionError(errorMessage(err));
      setBusy(false);
    }
  }

  async function decline() {
    setBusy(true);
    setActionError('');
    try {
      await teamAPI.declineInvitationByToken(token);
      setResolution('declined');
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <div className="nf">
        <p className="nf-logo">VALEX</p>
        <h1>This invite link isn&rsquo;t valid.</h1>
        <p>{loadError}</p>
        <button className="btn" onClick={() => navigate('/')}>
          Back to the desk
        </button>
      </div>
    );
  }

  if (!preview) {
    return (
      <div className="nf">
        <p className="nf-logo">VALEX</p>
        <h1>Loading your invite…</h1>
      </div>
    );
  }

  if (preview.status === 'EXPIRED') {
    return (
      <div className="nf">
        <p className="nf-logo">VALEX</p>
        <h1>This invite has expired.</h1>
        <p>Ask {preview.inviterName} to send a new one.</p>
        <button className="btn" onClick={() => navigate('/')}>
          Back to the desk
        </button>
      </div>
    );
  }

  if (preview.status === 'DECLINED' || resolution === 'declined') {
    return (
      <div className="nf">
        <p className="nf-logo">VALEX</p>
        <h1>Invite declined.</h1>
        <button className="btn" onClick={() => navigate('/')}>
          Back to the desk
        </button>
      </div>
    );
  }

  if (preview.status === 'ACCEPTED') {
    return (
      <div className="nf">
        <p className="nf-logo">VALEX</p>
        <h1>This invite was already accepted.</h1>
        <button className="btn" onClick={() => navigate('/app/board')}>
          Go to your boards
        </button>
      </div>
    );
  }

  const heading = `You're invited to ${preview.projectName}.`;
  const subtext = `${preview.inviterName} invited ${preview.email} to join as ${preview.role.charAt(0)}${preview.role.slice(1).toLowerCase()}.`;

  if (status === 'loading') {
    return (
      <div className="nf">
        <p className="nf-logo">VALEX</p>
        <h1>{heading}</h1>
        <p>{subtext}</p>
      </div>
    );
  }

  if (status === 'guest' || status === 'session-ended') {
    return (
      <div className="nf">
        <p className="nf-logo">VALEX</p>
        <h1>{heading}</h1>
        <p>{subtext}</p>
        <p>Log in or create an account with {preview.email} to accept.</p>
        <button className="btn" data-login="">
          Log in or sign up
        </button>
      </div>
    );
  }

  if (user && user.email.toLowerCase() !== preview.email.toLowerCase()) {
    return (
      <div className="nf">
        <p className="nf-logo">VALEX</p>
        <h1>{heading}</h1>
        <p>This invite is for {preview.email}, but you&rsquo;re signed in as {user.email}.</p>
        <button className="btn" onClick={() => navigate('/app/board')}>
          Go to your boards
        </button>
      </div>
    );
  }

  return (
    <div className="nf">
      <p className="nf-logo">VALEX</p>
      <h1>{heading}</h1>
      <p>{subtext}</p>
      {actionError && (
        <p className="er" role="alert">
          {actionError}
        </p>
      )}
      <div className="f">
        <button className="btn" onClick={accept} disabled={busy}>
          {busy ? 'Joining…' : 'Accept'}
        </button>
        <button className="lk k2" onClick={decline} disabled={busy}>
          Decline
        </button>
      </div>
    </div>
  );
}
