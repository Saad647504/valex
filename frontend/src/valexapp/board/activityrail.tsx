'use client';

import type { ActivityEntry, Person, Profile, Project } from '@/data';
import { useDemoStore } from '@/data';
import { activityTimeLabel, useMounted } from './dateformat';
import { taskLabel } from './tasklabel';

function minutesSeconds(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function ActivityRail({
  project,
  people,
  me,
  focus,
  onOpenTask,
}: {
  project: Project;
  people: Record<string, Person>;
  me: Profile;
  focus: { projectKey: string | null; taskId: number | null; seconds: number; running: boolean };
  onOpenTask: (taskId: number) => void;
}) {
  const store = useDemoStore();
  const mounted = useMounted();
  const entries = project.activity.slice(0, 5);
  const focusProject = focus.projectKey ? store.projectByKey(focus.projectKey) : undefined;
  const focusTask = focusProject?.tasks.find((t) => t.id === focus.taskId);
  const showFocusWidget = focusTask && (focus.running || focus.seconds > 0);

  return (
    <aside id="rail">
      <h2>Activity</h2>
      <div className="tl">
        {entries.length === 0 && <p className="nil">Moves and comments show up here.</p>}
        {entries.map((entry: ActivityEntry, i) => {
          // entry.taskId is a snapshot from whenever this entry was
          // logged - createTask() logs it against the task's negative,
          // temporary id, which the create then swaps out for a real one
          // right under this same entry. Following the alias here is
          // what keeps the row clickable and showing the real number,
          // rather than a dead placeholder forever.
          const resolvedTaskId = store.getRenumberedTaskId(project.key, entry.taskId);
          const task = project.tasks.find((t) => t.id === resolvedTaskId);
          const personName = entry.person === 'DU' ? 'You' : people[entry.person]?.name ?? entry.person;
          const color = entry.person === 'DU' ? me.color : people[entry.person]?.color ?? '#e2d3bd';
          const initials = entry.person === 'DU' ? me.initials : entry.person;
          return (
            <button key={i} disabled={!task} onClick={() => task && onOpenTask(task.id)}>
              <span className="av" style={{ background: color }}>
                {initials}
              </span>
              <span>
                <span className="wh">
                  <b>{personName}</b>
                  <small>{mounted ? activityTimeLabel(entry.at) : ''}</small>
                </span>
                {entry.verb[0].toUpperCase() + entry.verb.slice(1)}{' '}
                <span className="tag">{taskLabel(project.key, resolvedTaskId)}</span>{' '}
                {entry.rest}
              </span>
            </button>
          );
        })}
      </div>
      {showFocusWidget && focusTask && focusProject && (
        <div className="inf">
          <h2>In focus</h2>
          <p>
            <span className="tag">{taskLabel(focusProject.key, focusTask.id)}</span>
            {focusTask.t}
          </p>
          <div className="ft">
            <b>{minutesSeconds(focus.seconds)}</b>
            <button
              aria-label={focus.running ? 'Pause the session' : 'Resume the session'}
              onClick={() => store.toggleFocusRunning()}
            >
              <svg viewBox="0 0 24 24">
                <path d={focus.running ? 'M8 5v14M16 5v14' : 'M7 4l12 8-12 8z'} />
              </svg>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
