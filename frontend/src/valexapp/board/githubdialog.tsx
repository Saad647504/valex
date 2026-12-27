'use client';

import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Project } from '@/data';
import { useDemoStore } from '@/data';
import { GitIcon } from './icons';
import { say } from './toast';
import { taskLabel } from './tasklabel';

export interface GithubDialogHandle {
  open(): void;
}

const COMMIT_PATTERN = /\b(?:(close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+)?([A-Z]{2,5})-(\d+)\b/gi;

function sampleRepos(slug: string): string[] {
  return [slug, `${slug}-firmware`, 'notes'];
}

/** Connect-a-repo / push-a-commit dialog, ported from github() in gh.js. */
const GithubDialog = forwardRef<GithubDialogHandle, { projectIndex: number; project: Project }>(
  function GithubDialog({ projectIndex, project }, ref) {
    const store = useDemoStore();
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [step, setStep] = useState<'intro' | 'pick' | 'commit'>('intro');
    const [message, setMessage] = useState('');

    const slug = useMemo(
      () => project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'project',
      [project.name],
    );
    const activeTask = project.tasks.find((t) => t.c === 1) ?? project.tasks.find((t) => t.c === 0) ?? project.tasks[0];
    const taskRef = activeTask ? taskLabel(project.key, activeTask.id) : '';

    useImperativeHandle(ref, () => ({
      open() {
        if (project.repo) {
          setStep('commit');
          setMessage(activeTask ? (activeTask.c === 2 ? `${taskRef} small cleanup` : `fixes ${taskRef}, ready to ship`) : '');
        } else {
          setStep('intro');
        }
        dialogRef.current?.showModal();
      },
    }));

    const what = (() => {
      if (!activeTask) return '';
      const match = Array.from(message.matchAll(COMMIT_PATTERN)).find((m) => m[2].toUpperCase() === project.key);
      const task = match ? project.tasks.find((t) => t.id === Number(match[3])) : undefined;
      if (!task) return `Mention a task, like ${taskRef}, to link this commit.`;
      const done = !!match?.[1];
      return done && task.c !== 2 ? `Moves "${task.t}" to Done.` : `Adds the commit to "${task.t}".`;
    })();

    function close() {
      dialogRef.current?.close();
    }

    function pushCommit(e: React.FormEvent) {
      e.preventDefault();
      const trimmed = message.trim();
      close();
      if (!trimmed) return;
      const result = store.commit(projectIndex, trimmed);
      say(
        result
          ? result.finished
            ? `${taskLabel(project.key, result.taskId)} is done`
            : `Commit added to ${taskLabel(project.key, result.taskId)}`
          : 'Pushed. No task was mentioned.'
      );
    }

    return (
      <dialog ref={dialogRef} className="slipd" onClick={(e) => e.target === dialogRef.current && close()}>
        {step === 'intro' && (
          <form
            className="ghf"
            onSubmit={(e) => {
              e.preventDefault();
              setStep('pick');
            }}
          >
            <h2>Connect GitHub</h2>
            <p>Mention a task in a commit and it shows up on that task. Write &ldquo;fixes&rdquo; and the task is done.</p>
            <div className="f">
              <button className="yb gk">
                <GitIcon />
                Continue with GitHub
              </button>
              <button className="lk k2" type="button" onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        )}
        {step === 'pick' && (
          <form className="ghf" onSubmit={(e) => e.preventDefault()}>
            <h2>Choose a repository</h2>
            <p>These are sample repositories for the demo. With your own account, GitHub shows yours.</p>
            <div className="rl">
              {sampleRepos(slug).map((name) => (
                <button
                  type="button"
                  key={name}
                  onClick={() => {
                    store.connectRepo(projectIndex, `valex-demo/${name}`);
                    setStep('commit');
                    setMessage(activeTask ? `fixes ${taskRef}, ready to ship` : '');
                  }}
                >
                  <GitIcon />
                  <span>
                    valex-demo/<b>{name}</b>
                  </span>
                </button>
              ))}
            </div>
            <div className="f">
              <button className="lk k2" type="button" onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        )}
        {step === 'commit' && (
          <form className="ghf" onSubmit={pushCommit}>
            <h2>GitHub</h2>
            <p>
              Connected to <b>{project.repo}</b>. {activeTask ? 'This is a sample repo, so try a commit here.' : 'Add a task, then mention it in a commit.'}
            </p>
            {activeTask && (
              <>
                <label>
                  Commit message
                  <input
                    className="msg"
                    required
                    maxLength={90}
                    autoComplete="off"
                    spellCheck={false}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </label>
                <p className="what" aria-live="polite">
                  {what}
                </p>
                <div className="f">
                  <button className="yb">Push commit</button>
                  <button className="lk k2" type="button" onClick={close}>
                    Close
                  </button>
                </div>
              </>
            )}
            {!activeTask && (
              <div className="f">
                <button className="lk k2" type="button" onClick={close}>
                  Close
                </button>
              </div>
            )}
            <button
              className="lk off"
              type="button"
              onClick={() => {
                store.disconnectRepo(projectIndex);
                close();
                say('GitHub disconnected');
              }}
            >
              Disconnect
            </button>
          </form>
        )}
      </dialog>
    );
  },
);

export default GithubDialog;
