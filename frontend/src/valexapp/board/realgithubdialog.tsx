'use client';

import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import type { Project } from '@/data';
import { getServerStore } from '@/data/serverstore';
import { GitIcon } from './icons';
import { say } from './toast';

export interface RealGithubDialogHandle {
  open(): void;
  /** Reached after GitHub sent the browser back with ?code=&state= - BoardView already exchanged it; this just shows what came back. */
  openWithConnectResult(result: ConnectResult): void;
}

type ConnectOption = { installationId: number; repositoryId: number; repositoryFullName: string; installSettingsUrl: string };
export type ConnectResult =
  | { status: 'needs-install'; installUrl: string }
  | { status: 'no-repositories'; installSettingsUrl?: string }
  | { status: 'pick'; pickToken: string; options: ConnectOption[] }
  | { status: 'error'; message: string };

type Step = 'intro' | 'connecting' | 'needs-install' | 'no-repos' | 'pick' | 'connected' | 'error';

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return 'just now';
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min ago`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)} h ago`;
  return `${Math.floor(ms / 86_400_000)} d ago`;
}

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

/** Connect-a-real-repository dialog - the actual GitHub App OAuth flow, never a sample list (that's githubdialog.tsx, demo-only). */
const RealGithubDialog = forwardRef<RealGithubDialogHandle, { projectKey: string; project: Project }>(
  function RealGithubDialog({ projectKey, project }, ref) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [step, setStep] = useState<Step>('intro');
    const [options, setOptions] = useState<ConnectOption[]>([]);
    const [pickToken, setPickToken] = useState('');
    const [installUrl, setInstallUrl] = useState('');
    const [grantAccessUrl, setGrantAccessUrl] = useState('');
    const [errorMessage, setErrorMessage] = useState('');
    const [busy, setBusy] = useState(false);

    useImperativeHandle(ref, () => ({
      open() {
        setStep(project.repo ? 'connected' : 'intro');
        setErrorMessage('');
        dialogRef.current?.showModal();
      },
      openWithConnectResult(result) {
        if (result.status === 'needs-install') {
          setInstallUrl(result.installUrl);
          setStep('needs-install');
        } else if (result.status === 'no-repositories') {
          setGrantAccessUrl(result.installSettingsUrl ?? '');
          setStep('no-repos');
        } else if (result.status === 'pick') {
          setOptions(result.options);
          setPickToken(result.pickToken);
          setStep('pick');
        } else {
          setErrorMessage(result.message);
          setStep('error');
        }
        dialogRef.current?.showModal();
      },
    }));

    function close() {
      dialogRef.current?.close();
    }

    async function startConnect() {
      setBusy(true);
      try {
        const { authorizeUrl } = await getServerStore().startGithubConnect(projectKey);
        window.location.href = authorizeUrl;
      } catch (err) {
        setErrorMessage((err as Error)?.message || 'Could not reach GitHub. Try again in a moment.');
        setStep('error');
        setBusy(false);
      }
    }

    async function pickRepo(repositoryId: number) {
      setBusy(true);
      try {
        await getServerStore().pickGithubRepo(projectKey, pickToken, repositoryId);
        setStep('connected');
        say('GitHub connected');
      } catch (err) {
        setErrorMessage((err as Error)?.message || "That repository couldn't be connected.");
        setStep('error');
      } finally {
        setBusy(false);
      }
    }

    async function disconnect() {
      setBusy(true);
      try {
        await getServerStore().disconnectGithub(projectKey);
        close();
        say('GitHub disconnected');
      } catch (err) {
        setErrorMessage((err as Error)?.message || 'Could not disconnect right now.');
        setStep('error');
      } finally {
        setBusy(false);
      }
    }

    return (
      <dialog ref={dialogRef} className="slipd" onClick={(e) => e.target === dialogRef.current && close()}>
        {step === 'intro' && (
          <form className="ghf" onSubmit={(e) => { e.preventDefault(); void startConnect(); }}>
            <h2>Connect GitHub</h2>
            <p>Mention a task in a commit or pull request and it links to that task. Write &ldquo;fixes&rdquo; and the task finishes once it reaches the default branch.</p>
            <div className="f">
              <button className="yb gk" disabled={busy}>
                <GitIcon />
                {busy ? 'Opening GitHub…' : 'Continue with GitHub'}
              </button>
              <button className="lk k2" type="button" onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        )}
        {step === 'needs-install' && (
          <form className="ghf" onSubmit={(e) => e.preventDefault()}>
            <h2>Install the app first</h2>
            <p>The GitHub App isn&rsquo;t installed on any account you can see yet. Install it, then come back and continue - or if your organization requires approval, an owner needs to approve it first.</p>
            <div className="f">
              <a className="yb gk" href={installUrl} target="_blank" rel="noreferrer">
                <GitIcon />
                Install on GitHub
              </a>
              <button className="lk k2" type="button" disabled={busy} onClick={() => void startConnect()}>
                I installed it - continue
              </button>
              <button className="lk k2" type="button" onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        )}
        {step === 'no-repos' && (
          <form className="ghf" onSubmit={(e) => e.preventDefault()}>
            <h2>No repositories available</h2>
            <p>The app is installed, but it isn&rsquo;t granted access to any repository yet. Open the installation&rsquo;s settings on GitHub and give it access to at least one, then try again.</p>
            {grantAccessUrl && (
              <p className="what">
                <a className="lk k2" href={grantAccessUrl} target="_blank" rel="noreferrer">
                  Don&rsquo;t see it? Give the app access on GitHub
                </a>
              </p>
            )}
            <div className="f">
              <button className="lk k2" type="button" disabled={busy} onClick={() => void startConnect()}>
                Try again
              </button>
              <button className="lk k2" type="button" onClick={close}>
                Close
              </button>
            </div>
          </form>
        )}
        {step === 'pick' && (
          <form className="ghf" onSubmit={(e) => e.preventDefault()}>
            <h2>Choose a repository</h2>
            <p>These are the repositories your GitHub sign-in can actually see through this app.</p>
            <div className="rl">
              {options.map((o) => (
                <button type="button" key={o.repositoryId} disabled={busy} onClick={() => void pickRepo(o.repositoryId)}>
                  <GitIcon />
                  <span>{o.repositoryFullName}</span>
                </button>
              ))}
            </div>
            {options[0] && (
              <p className="what">
                <a className="lk k2" href={options[0].installSettingsUrl} target="_blank" rel="noreferrer">
                  Don&rsquo;t see it? Give the app access on GitHub
                </a>
              </p>
            )}
            <div className="f">
              <button className="lk k2" type="button" onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        )}
        {step === 'connected' && (
          <form className="ghf" onSubmit={(e) => e.preventDefault()}>
            <h2>GitHub</h2>
            <p>
              Connected to <b>{project.repo}</b>.
            </p>
            {project.githubAccessLost && (
              <p className="what" aria-live="polite">
                Access to this repository was lost - it may have been renamed, or the app uninstalled. Reconnect below.
              </p>
            )}
            {!project.githubAccessLost && (
              <p className="what" aria-live="polite">
                {project.githubCheckedAt ? `Checked ${timeAgo(project.githubCheckedAt)}.` : 'Waiting for the first commit.'}
              </p>
            )}
            {project.githubCommits && project.githubCommits.length > 0 && (
              <ul className="rl" aria-label="Recent commits">
                {project.githubCommits.slice(0, 5).map((c) => (
                  <li key={c.sha}>
                    <a href={c.url} target="_blank" rel="noreferrer">
                      <code>{shortSha(c.sha)}</code> {c.message.length > 72 ? `${c.message.slice(0, 72)}…` : c.message}
                    </a>
                    <small> — {c.authorName}{c.finishedTask ? ' (finished a task)' : ''}</small>
                  </li>
                ))}
              </ul>
            )}
            <div className="f">
              {project.githubAccessLost && (
                <button className="yb gk" type="button" disabled={busy} onClick={() => void startConnect()}>
                  <GitIcon />
                  Reconnect
                </button>
              )}
              <button className="lk k2" type="button" onClick={close}>
                Close
              </button>
            </div>
            <button className="lk off" type="button" disabled={busy} onClick={() => void disconnect()}>
              Disconnect
            </button>
          </form>
        )}
        {step === 'error' && (
          <form className="ghf" onSubmit={(e) => e.preventDefault()}>
            <h2>GitHub</h2>
            <p>{errorMessage || 'Something went wrong talking to GitHub.'}</p>
            <div className="f">
              <button className="lk k2" type="button" onClick={() => setStep(project.repo ? 'connected' : 'intro')}>
                Back
              </button>
              <button className="lk k2" type="button" onClick={close}>
                Close
              </button>
            </div>
          </form>
        )}
      </dialog>
    );
  }
);

export default RealGithubDialog;
