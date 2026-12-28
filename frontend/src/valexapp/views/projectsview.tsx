'use client';

import { useEffect, useRef } from 'react';
import { useDemoState, useDemoStore } from '@/data';
import { useAppRouter } from '../router/useapprouter';
import { dueOffsetDays, shortDate } from '../board/dateformat';
import Waiting from '../chrome/waiting';
import ConfirmDialog, { type ConfirmDialogHandle } from '../board/confirmdialog';
import { say } from '../board/toast';
import ProjectForm, { type ProjectFormHandle } from './projectform';

export default function ProjectsView({ hidden }: { hidden?: boolean }) {
  const state = useDemoState();
  const store = useDemoStore();
  const { navigate } = useAppRouter();
  const formRef = useRef<ProjectFormHandle>(null);
  const confirmRef = useRef<ConfirmDialogHandle>(null);

  useEffect(() => {
    if (!hidden) document.title = 'Projects – Valex';
  }, [hidden]);

  function openProject(i: number) {
    store.openProject(i);
    navigate('/app/board');
  }

  function removeOrLeave(i: number) {
    const p = state.projects[i];
    if (state.projects.length < 2) {
      say('Keep at least one project');
      return;
    }
    confirmRef.current?.open({
      heading: `${p.own ? 'Delete' : 'Leave'} ${p.name}?`,
      body: p.own ? 'Its tasks go with it.' : 'You can be invited again.',
      confirmLabel: p.own ? 'Delete' : 'Leave',
      onConfirm: () => store.deleteOrLeaveProject(i),
    });
  }

  return (
    <section className="page" id="p-projects" hidden={hidden}>
      <header>
        <div>
          <h1>Projects</h1>
        </div>
        <div className="r">
          <button className="yb" disabled={state.loadStatus === 'loading'} onClick={() => formRef.current?.open(null)}>
            New project
          </button>
        </div>
      </header>
      <div className="books">
        {state.loadStatus === 'loading' && (
          <div className="pr-wait">
            <Waiting>Getting your projects</Waiting>
          </div>
        )}
        {state.loadStatus !== 'loading' && !state.projects.length && (
          <p className="none">{state.loadStatus === 'failed' ? 'Couldn\u2019t load your projects. Reload the page to try again.' : 'No projects yet.'}</p>
        )}
        {state.projects.map((p, i) => {
          const done = p.tasks.filter((k) => k.c === 2).length;
          const total = p.tasks.length;
          const soon = p.tasks.filter((k) => k.c < 2 && k.due != null && dueOffsetDays(k.due) <= 2).length;
          const next = p.tasks
            .filter((k) => k.c < 2)
            .slice()
            .sort((a, b) => (a.due ? dueOffsetDays(a.due) : 99) - (b.due ? dueOffsetDays(b.due) : 99))
            .slice(0, 3);
          return (
            <article className="book" key={p.key}>
              <em>{p.key}</em>
              <h2>{p.name}</h2>
              <p>{p.desc || 'No description yet.'}</p>
              <ul className="nx">
                {next.map((k) => (
                  <li key={k.id}>
                    <span>{k.t}</span>
                    <i>{k.due == null ? '' : shortDate(k.due)}</i>
                  </li>
                ))}
              </ul>
              <div className="pb2">
                <i style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
              </div>
              <div className="bf">
                <span>{total ? `${done} of ${total} done` : 'No tasks yet'}</span>
                <span>{soon ? <b>{soon} due soon</b> : ''}</span>
              </div>
              <div className="bf">
                <span className="avs">
                  {p.who.map((w) => (
                    <span key={w} className="av" style={{ background: w === 'DU' ? state.me.color : state.people[w]?.color ?? '#e2d3bd' }}>
                      {w === 'DU' ? state.me.initials : w}
                    </span>
                  ))}
                </span>
                <span>
                  {p.own ? (
                    <>
                      <button onClick={() => formRef.current?.open(i)}>Rename</button>
                      <button onClick={() => removeOrLeave(i)}>Delete</button>
                    </>
                  ) : (
                    <button onClick={() => removeOrLeave(i)}>Leave</button>
                  )}
                </span>
              </div>
              <button className="op" aria-label={`Open ${p.name}`} onClick={() => openProject(i)} />
            </article>
          );
        })}
      </div>
      <ProjectForm ref={formRef} />
      <ConfirmDialog ref={confirmRef} />
    </section>
  );
}
