'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/data/auth';
import { setPendingGithubCallback } from '@/data/githubCallbackBus';
import { githubAPI } from '@/lib/api';
import { useAppRouter } from '../router/useapprouter';

function errorMessage(err: unknown): string {
  const anyErr = err as { body?: { error?: string; message?: string }; message?: string } | null;
  return anyErr?.body?.message || anyErr?.body?.error || anyErr?.message || 'That GitHub sign-in could not be confirmed.';
}

/**
 * The one fixed address (/app/github) GitHub is told to send the
 * browser back to, for both linking a personal account and connecting
 * a project (BUILD.md Phase 4 review point 1) - a project-specific URL
 * would be a different redirect_uri every time, which a real GitHub
 * App refuses outright. This page itself does the exchange, learns
 * from the server where "back" actually means, hands the result off
 * through githubCallbackBus for BoardView or SettingsView to pick up,
 * then navigates there - never rendered as part of the normal app
 * chrome, since it's only ever a few hundred milliseconds of transit.
 */
export default function GithubCallbackView() {
  const { status } = useAuth();
  const { navigate } = useAppRouter();
  const [message, setMessage] = useState('Connecting to GitHub…');
  const [failed, setFailed] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (status === 'loading' || startedRef.current) return;

    if (status !== 'authenticated') {
      setFailed(true);
      setMessage('You need to be signed in to finish connecting GitHub.');
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const error = params.get('error');
    if (!state || (!code && !error)) {
      setFailed(true);
      setMessage('This GitHub link is missing something it needs. Go back and try again.');
      return;
    }

    startedRef.current = true;
    const request = error ? { error, state } : { code: code!, state };
    void githubAPI
      .callback(request)
      .then((result) => {
        setPendingGithubCallback(result);
        // Removes code/state from the address bar immediately (review
        // point 1) - a refresh of this page must never resubmit a
        // one-time code.
        if (result.kind === 'project') navigate(`/app/board/${result.projectKey}`, { replace: true });
        else if (result.kind === 'cancelled' && result.projectKey) navigate(`/app/board/${result.projectKey}`, { replace: true });
        else navigate('/app/settings', { replace: true });
      })
      .catch((err) => {
        startedRef.current = false;
        setFailed(true);
        setMessage(errorMessage(err));
      });
  }, [status, navigate]);

  return (
    <div className="nf">
      <p className="nf-logo">VALEX</p>
      <h1>{message}</h1>
      {failed && (
        <button className="btn" onClick={() => navigate('/app/board')}>
          Back to your boards
        </button>
      )}
    </div>
  );
}
