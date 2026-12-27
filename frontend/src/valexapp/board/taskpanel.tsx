'use client';

import { useEffect, useRef, useState } from 'react';
import type { Person, Profile, Project, Task } from '@/data';
import { useDemoState, useDemoStore } from '@/data';
import { useAppRouter } from '../router/useapprouter';
import { CheckIcon, CloseIcon, GitIcon } from './icons';
import { toDateInputValue } from './dateformat';
import { say } from './toast';
import { taskLabel } from './tasklabel';
import ConfirmDialog, { type ConfirmDialogHandle } from './confirmdialog';

const STATUS_LABELS = ['To do', 'In progress', 'Done'] as const;
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;
const ESTIMATES = ['30 min', '1 h', '2 h', '3 h', '4 h'] as const;
const SUGGEST = '__suggest__';

function hm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 min';
}

export default function TaskPanel({
  projectIndex,
  project,
  task,
  people,
  me,
  onClose,
  flipCapture,
  onOpenGithub,
}: {
  projectIndex: number;
  project: Project;
  task: Task;
  people: Record<string, Person>;
  me: Profile;
  onClose: () => void;
  flipCapture: () => void;
  onOpenGithub: () => void;
}) {
  const store = useDemoStore();
  const state = useDemoState();
  const { navigate } = useAppRouter();
  const [title, setTitle] = useState(task.t);
  const [description, setDescription] = useState(task.n);
  const [checklistDraft, setChecklistDraft] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const confirmRef = useRef<ConfirmDialogHandle>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const lastTaskIdRef = useRef(task.id);
  useEffect(() => {
    const prevId = lastTaskIdRef.current;
    lastTaskIdRef.current = task.id;
    // A pure renumber (this exact task's provisional id just got swapped
    // for its real one, content unchanged) must not stomp whatever's
    // being typed right now - only a genuine switch to a different task,
    // or someone else's edit arriving for this same one, resyncs.
    if (prevId !== task.id && store.getRenumberedTaskId(project.key, prevId) === task.id) return;
    setTitle(task.t);
    setDescription(task.n);
  }, [task.id, task.t, task.n, store, project.key]);

  const lastFocusedIdRef = useRef(task.id);
  useEffect(() => {
    const prevId = lastFocusedIdRef.current;
    lastFocusedIdRef.current = task.id;
    // Same reasoning as above - a pure renumber must not yank focus away
    // from whatever field is being typed in right now.
    if (prevId !== task.id && store.getRenumberedTaskId(project.key, prevId) === task.id) return;
    closeButtonRef.current?.focus({ preventScroll: true });
  }, [task.id, store, project.key]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const doneCount = task.ck.filter((x) => x[1]).length;

  function startFocusOnTask() {
    onClose();
    const sameTarget = state.focus.projectKey === project.key && state.focus.taskId === task.id;
    if (!sameTarget) {
      store.finishFocus();
      store.setFocusTask(project.key, task.id);
    }
    if (!store.getSnapshot().focus.running) store.toggleFocusRunning();
    navigate('/app/focus');
  }

  return (
    <article id="task">
      <div className="top">
        <span>
          {project.name} / {taskLabel(project.key, task.id)}
        </span>
        <button id="tx" ref={closeButtonRef} aria-label="Close task" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <input
        className="tt"
        aria-label="Title"
        maxLength={90}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => {
          store.updateTaskTitle(projectIndex, task.id, title);
          setTitle((t) => t.trim() || task.t);
        }}
      />
      <div className="cols">
        <div className="main">
          <textarea
            aria-label="Description"
            placeholder="Add a description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => store.updateTaskDescription(projectIndex, task.id, description)}
          />
          <div className="ckh">
            <h3>Checklist</h3>
            <span>{task.ck.length ? `${doneCount} of ${task.ck.length}` : ''}</span>
          </div>
          <div className="cks">
            {task.ck.map(([text, done], i) => (
              <button
                key={i}
                className={`ck${done ? ' y' : ''}`}
                aria-pressed={done}
                onClick={() => store.toggleChecklistItem(projectIndex, task.id, i)}
              >
                <span className={`bx${done ? ' y' : ''}`}>
                  <CheckIcon />
                </span>
                <span>{text}</span>
              </button>
            ))}
          </div>
          <form
            className="adc"
            onSubmit={(e) => {
              e.preventDefault();
              if (checklistDraft.trim()) {
                store.addChecklistItem(projectIndex, task.id, checklistDraft);
                setChecklistDraft('');
              }
            }}
          >
            <input
              placeholder="Add a step"
              aria-label="Add a step"
              value={checklistDraft}
              onChange={(e) => setChecklistDraft(e.target.value)}
            />
          </form>
          <h3>Commits</h3>
          <div className="ghl">
            {(task.gh ?? []).map(([hash, msg, person], i) => (
              <div key={i}>
                <GitIcon />
                <code>{hash}</code>
                <p>{msg}</p>
                <small>{person === 'DU' ? 'You' : people[person]?.name ?? person}</small>
              </div>
            ))}
            {project.repo ? (
              <p className="no">
                Write <b>{taskLabel(project.key, task.id)}</b> in a commit and it shows up here.
              </p>
            ) : (
              <button type="button" className="lk k2" onClick={onOpenGithub}>
                Connect GitHub
              </button>
            )}
          </div>
          <h3>Discussion</h3>
          <div className="cm">
            {task.cm.length === 0 && <p className="no">No comments yet.</p>}
            {task.cm.map(([person, text], i) => (
              <div key={i}>
                <span className="av" style={{ background: person === 'DU' ? me.color : people[person]?.color ?? '#e2d3bd' }}>
                  {person === 'DU' ? me.initials : person}
                </span>
                <p>
                  <b>{person === 'DU' ? 'You' : people[person]?.name ?? person}</b>
                  {text}
                </p>
              </div>
            ))}
          </div>
          <form
            className="say"
            onSubmit={(e) => {
              e.preventDefault();
              if (commentDraft.trim()) {
                store.addComment(projectIndex, task.id, commentDraft);
                setCommentDraft('');
              }
            }}
          >
            <input
              placeholder="Write a comment"
              aria-label="Write a comment"
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
            />
            <button className="sn">Send</button>
          </form>
        </div>
        <dl>
          <label>
            Status
            <select
              id="ts"
              className={`s${task.c}`}
              value={STATUS_LABELS[task.c]}
              onChange={(e) => {
                flipCapture();
                store.updateTaskStatus(projectIndex, task.id, STATUS_LABELS.indexOf(e.target.value as (typeof STATUS_LABELS)[number]) as 0 | 1 | 2);
              }}
            >
              {STATUS_LABELS.map((label) => (
                <option key={label}>{label}</option>
              ))}
            </select>
          </label>
          <label>
            Assigned to
            <select
              id="tw"
              value={task.w}
              onChange={async (e) => {
                const value = e.target.value;
                if (value === SUGGEST) {
                  const result = await store.suggestAssignee(projectIndex, task.id);
                  if (result) say(result.message);
                } else {
                  store.updateTaskAssignee(projectIndex, task.id, value);
                }
              }}
            >
              {project.who
                // The server refuses a Viewer as an assignee (BUILD.md's
                // own rule) - leaving them out here means picking one
                // never gets to that refusal in the first place. Someone
                // already assigned who became a Viewer since stays in the
                // list, so their name doesn't just vanish from under them.
                .filter((w) => project.roles[w] !== 'Viewer' || w === task.w)
                .map((w) => (
                  <option key={w} value={w}>
                    {people[w]?.name ?? w}
                  </option>
                ))}
              <option value={SUGGEST}>Suggest someone</option>
            </select>
          </label>
          <label>
            Due
            <input
              type="date"
              id="td"
              value={toDateInputValue(task.due)}
              onChange={(e) => store.updateTaskDue(projectIndex, task.id, e.target.value || null)}
            />
          </label>
          <label>
            Priority
            <select
              id="tp"
              className={`p ${task.p}`}
              value={task.p}
              onChange={(e) => store.updateTaskPriority(projectIndex, task.id, e.target.value as Task['p'])}
            >
              {PRIORITIES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Estimate
            <select id="te" value={task.e} onChange={(e) => store.updateTaskEstimate(projectIndex, task.id, e.target.value)}>
              {ESTIMATES.map((e) => (
                <option key={e}>{e}</option>
              ))}
            </select>
          </label>
          <div className="seg3">
            {task.ck.map(([, done], i) => (
              <i key={i} className={done ? 'y' : undefined} />
            ))}
          </div>
          <div className="ftm">
            <span>Focus time</span>
            <b>{hm(task.ft || 0)}</b>
          </div>
          <button className="yb" id="tf" onClick={startFocusOnTask}>
            Start focus
          </button>
          <button
            className="ln del"
            id="tdl"
            onClick={() =>
              confirmRef.current?.open({
                heading: 'Delete this task?',
                body: `${taskLabel(project.key, task.id)} goes for good, with its comments and steps.`,
                confirmLabel: 'Delete',
                onConfirm: () => {
                  store.deleteTask(projectIndex, task.id);
                  onClose();
                  say('Task deleted');
                },
              })
            }
          >
            Delete task
          </button>
        </dl>
      </div>
      <ConfirmDialog ref={confirmRef} />
    </article>
  );
}
