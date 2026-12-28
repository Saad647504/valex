'use client';

import { useEffect } from 'react';
import { useDemoState, useDemoStore } from '@/data';
import { useAppRouter } from '../router/useapprouter';
import { say } from '../board/toast';
import NoProjectState from './noprojectstate';

function hm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min';
}
function mins(e: string): number {
  return e.includes('h') ? parseFloat(e) * 60 : parseFloat(e);
}

export default function FocusView({ hidden }: { hidden?: boolean }) {
  const state = useDemoState();
  const store = useDemoStore();
  const { navigate } = useAppRouter();
  const project = state.projects[state.activeProjectIndex];
  const mine = project ? project.tasks.filter((t) => t.c < 2 && t.w === 'DU') : [];
  const focusProject = state.focus.projectKey ? state.projects.find((p) => p.key === state.focus.projectKey) : undefined;
  const focusTask = focusProject?.tasks.find((t) => t.id === state.focus.taskId);
  const shouldReset = state.focus.taskId != null ? !focusTask && !state.focus.running && state.focus.seconds === 0 : !focusTask;

  useEffect(() => {
    if (hidden || !shouldReset || !project) return;
    const fallback = mine[0];
    store.setFocusTask(project.key, fallback ? fallback.id : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, shouldReset, project?.key]);

  // Every app page mounts unconditionally (see shell.tsx) - a brand new
  // real account genuinely has zero projects until it creates one.
  if (!project) return <NoProjectState pageId="p-focus" hidden={hidden} />;

  const task = shouldReset ? undefined : focusTask;
  const list = task && !(focusProject === project && mine.some((m) => m.id === task.id)) ? [task, ...mine] : mine;
  const soFar = task ? (task.ft || 0) + state.focus.seconds / 60 : 0;
  const estimateMinutes = task ? mins(task.e) : 1;
  // No task, no time: a session whose task is gone must not keep counting on screen.
  const spent = task ? state.focus.seconds : 0;
  const minutes = Math.floor(spent / 60);
  const seconds = spent % 60;

  function keepProgress(): number {
    if (!task || state.focus.seconds < 30) return 0;
    const m = Math.max(1, Math.round(state.focus.seconds / 60));
    store.finishFocus();
    return m;
  }

  function pick(id: number) {
    if (task?.id === id) return;
    const m = keepProgress();
    if (m) say(`Saved ${hm(m)} to the last task`);
    store.setFocusTask(project.key, id);
  }

  function finish() {
    const m = keepProgress();
    if (!m) store.finishFocus();
    say(m ? `Saved ${hm(m)} to the task` : 'Under 30 seconds, so nothing was saved');
  }

  return (
    <section className="page" id="p-focus" hidden={hidden}>
      <div className="clock">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/valex/c/timer2.webp" alt="" loading="lazy" />
        <h1>{task ? task.t : 'Nothing to focus on'}</h1>
        <time>
          {String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
        </time>
        <div className="track">
          <i style={{ transform: `scaleX(${Math.min(1, soFar / estimateMinutes)})` }} />
        </div>
        <div className="u">
          <span className="sofar">{task ? `${hm(Math.max(1, Math.round(soFar)))} on this task so far` : ''}</span>
          <span>{task ? `Estimate ${task.e}` : ''}</span>
        </div>
        <div className="f">
          <button className="btn" disabled={!task} onClick={() => store.toggleFocusRunning()}>
            {task && state.focus.running ? 'Pause' : spent ? 'Resume' : 'Start'}
          </button>
          <button className="ln" hidden={!task || (!state.focus.seconds && !state.focus.running)} onClick={finish}>
            Finish
          </button>
        </div>
      </div>
      <div className="pick">
        <h2>Your open tasks</h2>
        {list.length ? (
          list.map((k) => (
            <button key={k.id} aria-pressed={k.id === task?.id} onClick={() => pick(k.id)}>
              {k.t}
              <small>{k.e}</small>
            </button>
          ))
        ) : (
          <>
            <p>Nothing is assigned to you on this project.</p>
            <button className="lk" onClick={() => navigate('/app/board')}>
              Go to the board
            </button>
          </>
        )}
      </div>
    </section>
  );
}
