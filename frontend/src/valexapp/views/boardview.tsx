'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useDemoState, useDemoStore } from '@/data';
import { hasRealSession } from '@/data/auth';
import { peekPendingGithubCallback, takePendingGithubCallback } from '@/data/githubCallbackBus';
import { SLOW_REQUEST_EVENT, type SlowRequestDetail } from '@/lib/api';
import { useAppRouter } from '../router/useapprouter';
import Card from '../board/card';
import ActivityRail from '../board/activityrail';
import TaskPanel from '../board/taskpanel';
import GithubDialog, { type GithubDialogHandle } from '../board/githubdialog';
import RealGithubDialog, { type RealGithubDialogHandle } from '../board/realgithubdialog';
import ProjectForm, { type ProjectFormHandle } from './projectform';
import { attachBoardDrag } from '../board/dragcontroller';
import { useCardFlip } from '../board/useflip';
import { GitIcon } from '../board/icons';

const COLUMN_NAMES = ['To do', 'In progress', 'Done'] as const;

export default function BoardView({
  hidden,
  projectId,
  taskId,
}: {
  hidden?: boolean;
  projectId?: string;
  taskId?: string;
}) {
  const state = useDemoState();
  const store = useDemoStore();
  const { navigate } = useAppRouter();

  const projectIndex = useMemo(() => {
    if (projectId) {
      const i = state.projects.findIndex((p) => p.key.toLowerCase() === projectId.toLowerCase());
      if (i >= 0) return i;
    }
    return state.activeProjectIndex;
  }, [projectId, state.projects, state.activeProjectIndex]);

  const project = state.projects[projectIndex];

  useEffect(() => {
    if (!hidden) document.title = `${project ? project.name + ' – ' : ''}Board – Valex`;
  }, [hidden, project]);

  useEffect(() => {
    if (!hidden && projectId && project && projectIndex !== state.activeProjectIndex) {
      store.openProject(projectIndex);
    }
  }, [hidden, projectId, project, projectIndex, state.activeProjectIndex, store]);

  const boardRef = useRef<HTMLDivElement>(null);
  const flipCapture = useCardFlip(boardRef);
  const [addingColumn, setAddingColumn] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const githubRef = useRef<GithubDialogHandle>(null);
  const realGithubRef = useRef<RealGithubDialogHandle>(null);
  const realSession = hasRealSession();

  // GitHub's one fixed callback page (/app/github) already resolved the
  // code/state server-side and navigated here - this just picks up its
  // result from the handoff bus, if it's actually meant for this
  // project. `peek`, not `take`, first: SettingsView's own effect is
  // reading the same bus, and whichever of the two the result doesn't
  // match has to leave it alone for the other rather than consuming it
  // blind.
  useEffect(() => {
    if (!realSession || !project) return;
    const pending = peekPendingGithubCallback();
    if (!pending) return;
    if (pending.kind === 'project' && pending.projectKey === project.key) {
      takePendingGithubCallback();
      realGithubRef.current?.openWithConnectResult(pending.result);
    } else if (pending.kind === 'cancelled' && pending.projectKey === project.key) {
      takePendingGithubCallback();
      realGithubRef.current?.openWithConnectResult({ status: 'error', message: 'You cancelled connecting GitHub.' });
    }
  }, [project, realSession]);

  const openTaskId = taskId != null ? Number(taskId) : null;
  // A brand-new task's number can change once its create resolves (the
  // server's own counter never goes back down after a delete, so the
  // guessed provisional id can be lower than the real one) - if this is
  // the task open right now, follow it to its current number rather than
  // finding nothing and closing the panel.
  const resolvedTaskId = openTaskId != null && project ? store.getRenumberedTaskId(project.key, openTaskId) : openTaskId;
  const openTask = resolvedTaskId != null ? project?.tasks.find((t) => t.id === resolvedTaskId) : undefined;

  const firstProjectFormRef = useRef<ProjectFormHandle>(null);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const handler = (event: Event) => setSlow(!!(event as CustomEvent<SlowRequestDetail>).detail?.slow);
    window.addEventListener(SLOW_REQUEST_EVENT, handler);
    return () => window.removeEventListener(SLOW_REQUEST_EVENT, handler);
  }, []);

  function navigateBoard(withTask?: number, opts?: { replace?: boolean }) {
    if (!project) return;
    const base = `/app/board/${project.key}`;
    const replace = opts?.replace || withTask == null;
    navigate(withTask != null ? `${base}?task=${withTask}` : base, replace ? { replace: true } : undefined);
  }

  // The number just changed under the still-open panel above - catch the
  // address up to it, in place, so Back still goes back to the board, not
  // to the task under its old (no longer valid) number.
  useEffect(() => {
    if (openTaskId != null && resolvedTaskId != null && resolvedTaskId !== openTaskId) {
      navigateBoard(resolvedTaskId, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTaskId, resolvedTaskId]);

  useEffect(() => {
    const root = boardRef.current;
    if (!root || !project) return;
    const cleanup = attachBoardDrag(root, {
      onOpenTask: (id) => navigateBoard(id),
      onToggleDone: (id) => store.toggleTaskDone(projectIndex, id),
      onToggleChecklistRow: (id, index) => store.toggleChecklistItem(projectIndex, id, index),
      onArrowMove: (id, toColumn) => store.setTaskColumn(projectIndex, id, toColumn as 0 | 1 | 2),
      beforeReorder: flipCapture,
      onDrop: (id, toColumn, beforeTaskId) => store.moveTaskViaDrag(projectIndex, id, toColumn as 0 | 1 | 2, beforeTaskId),
    });
    return cleanup;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.key, projectIndex]);

  if (!project) {
    // A genuinely empty board used to render nothing at all - no "it's
    // loading", no "it failed", no "you have no projects yet", just a
    // blank page with nothing to press.
    if (state.loadStatus === 'failed') {
      return (
        <section className="page" id="p-board" hidden={hidden}>
          <div className="empty-state">
            <p>Couldn&rsquo;t load your board.</p>
            <button className="yb" type="button" onClick={() => store.retryLoad()}>
              Try again
            </button>
          </div>
        </section>
      );
    }
    if (state.loadStatus === 'loading') {
      // The same three pads as the real board, so nothing jumps when the tasks arrive.
      return (
        <section className={`page${state.activityRailOpen ? '' : ' norail'}`} id="p-board" hidden={hidden} aria-busy="true">
          <header>
            <div>
              <h1 id="pn" role="status">
                {slow ? 'Waking up the server' : 'Opening your board'}
              </h1>
            </div>
            <p className="slow">{slow && 'This can take up to a minute.'}</p>
          </header>
          <div id="bd" aria-hidden="true">
            <div id="board">
              {COLUMN_NAMES.map((name, column) => (
                <section className={`sheet${column === 2 ? ' done' : ''}`} key={name}>
                  <h2>
                    <em>{name}</em>
                  </h2>
                  <div className="list">
                    {[0, 1, 2].slice(column === 1 ? 1 : 0).map((n) => (
                      <div className="card ghost" key={n}>
                        <i />
                        <i />
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
            {state.activityRailOpen && <aside id="rail" />}
          </div>
        </section>
      );
    }
    return (
      <section className="page" id="p-board" hidden={hidden}>
        <div className="empty-state">
          <h1>Name your first project.</h1>
          <button className="yb" type="button" onClick={() => firstProjectFormRef.current?.open(null, 'Name your first project.')}>
            New project
          </button>
        </div>
        <ProjectForm ref={firstProjectFormRef} />
      </section>
    );
  }

  const filtered = (tasks: typeof project.tasks) => {
    switch (state.boardFilter) {
      case 'mine':
        return tasks.filter((t) => t.w === 'DU');
      case 'high':
        return tasks.filter((t) => t.p === 'High' || t.p === 'Urgent');
      default:
        return tasks;
    }
  };

  function addTask(column: number) {
    const text = draft.trim();
    setAddingColumn(null);
    setDraft('');
    if (text) store.createTask(projectIndex, column as 0 | 1 | 2, text);
  }

  return (
    <section className={`page${state.activityRailOpen ? '' : ' norail'}`} id="p-board" hidden={hidden}>
      <header>
        <div>
          <h1 id="pn">{project.name}</h1>
        </div>
        <div className="team" aria-label={`Team: ${project.who.length} people`}>
          {project.who.map((w) => (
            <span
              key={w}
              className="av"
              style={{ background: w === 'DU' ? state.me.color : state.people[w]?.color }}
            >
              {w === 'DU' ? state.me.initials : w}
            </span>
          ))}
        </div>
        <label className="fl">
          Filter
          <select
            aria-label="Filter tasks"
            value={state.boardFilter}
            onChange={(e) => {
              flipCapture();
              store.setBoardFilter(e.target.value as typeof state.boardFilter);
            }}
          >
            <option value="all">Everyone</option>
            <option value="mine">Mine</option>
            <option value="high">High priority</option>
          </select>
        </label>
        <button
          className="lk"
          id="rt"
          aria-expanded={state.activityRailOpen}
          onClick={() => store.toggleActivityRail()}
        >
          {state.activityRailOpen ? 'Hide activity' : 'Show activity'}
        </button>
        {(!realSession || state.githubEnabled !== false) && (
          <button
            className="lk"
            id="ghb"
            onClick={() => (realSession ? realGithubRef.current?.open() : githubRef.current?.open())}
          >
            <GitIcon />
            {project.repo ? 'GitHub' : 'Connect GitHub'}
          </button>
        )}
        <button className="yb" id="add" onClick={() => setAddingColumn(0)}>
          New task
        </button>
      </header>
      <div id="bd">
        <div id="board" ref={boardRef}>
          {COLUMN_NAMES.map((name, column) => {
            const tasks = filtered(project.tasks.filter((t) => t.c === column));
            return (
              <section className={`sheet${column === 2 ? ' done' : ''}`} key={column} data-c={column}>
                <h2>
                  <em>{name}</em>
                  <span>{project.tasks.filter((t) => t.c === column).length}</span>
                  <button aria-label={`Add a task to ${name}`} onClick={() => setAddingColumn(column)}>
                    +
                  </button>
                </h2>
                <div className="list">
                  {addingColumn === column && (
                    <div className="card new">
                      <input
                        autoFocus
                        placeholder="What needs doing?"
                        aria-label={`New task in ${name}`}
                        maxLength={90}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onBlur={() => addTask(column)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') addTask(column);
                          if (e.key === 'Escape') {
                            setAddingColumn(null);
                            setDraft('');
                          }
                        }}
                      />
                    </div>
                  )}
                  {tasks.length === 0 && column === 0 && project.tasks.length === 0 && (
                    <p className="nil">Nothing here yet. Add the first task and it shows up for everyone.</p>
                  )}
                  {tasks.map((task) => (
                    <Card
                      key={task.id}
                      task={task}
                      projectKey={project.key}
                      people={state.people}
                      me={state.me}
                      selected={task.id === resolvedTaskId}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
        {state.activityRailOpen && (
          <ActivityRail
            project={project}
            people={state.people}
            me={state.me}
            focus={state.focus}
            onOpenTask={(id) => navigateBoard(id)}
          />
        )}
      </div>
      {openTask && (
        <TaskPanel
          projectIndex={projectIndex}
          project={project}
          task={openTask}
          people={state.people}
          me={state.me}
          onClose={() => navigateBoard()}
          flipCapture={flipCapture}
          onOpenGithub={() => (realSession ? realGithubRef.current?.open() : githubRef.current?.open())}
        />
      )}
      {realSession ? (
        <RealGithubDialog ref={realGithubRef} projectKey={project.key} project={project} />
      ) : (
        <GithubDialog ref={githubRef} projectIndex={projectIndex} project={project} />
      )}
    </section>
  );
}
