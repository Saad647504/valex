import type { Person, Profile, Task } from '@/data';
import { CalendarIcon, ChecklistIcon, CheckIcon, GitIcon } from './icons';
import { dueOffsetDays, shortDate } from './dateformat';
import { taskLabel } from './tasklabel';

/**
 * One task card, ported from the preview's card() function in index.html.
 * FT-14 specifically shows its checklist inline instead of just a count -
 * that's the preview's own hardcoded "hero task" demo quirk, kept as-is.
 */
export default function Card({
  task,
  projectKey,
  people,
  me,
  selected,
}: {
  task: Task;
  projectKey: string;
  people: Record<string, Person>;
  me: Profile;
  selected: boolean;
}) {
  const isHero = projectKey === 'FT' && task.id === 14;
  const hot = isHero && task.c < 2;
  const doneCount = task.ck.filter((x) => x[1]).length;
  const assigneeName = task.w === 'DU' ? 'You' : people[task.w]?.name ?? task.w;
  const avatarColor = task.w === 'DU' ? me.color : people[task.w]?.color ?? '#e2d3bd';
  const avatarInitials = task.w === 'DU' ? me.initials : task.w;
  const dueHot = task.c < 2 && task.due != null && dueOffsetDays(task.due) < 2;
  const showInlineChecklist = isHero && task.c < 2 && task.ck.length > 0;

  const countBadges = (
    <span className="ls1">
      {task.ck.length > 0 && (
        <>
          <ChecklistIcon />
          <span>
            {doneCount}/{task.ck.length}
          </span>
        </>
      )}
      {!!task.gh?.length && (
        <span className="gc">
          <GitIcon />
          {task.gh.length}
        </span>
      )}
    </span>
  );

  const due = task.due != null && (
    <i className={dueHot ? 'hi' : undefined}>
      <CalendarIcon />
      {shortDate(task.due)}
    </i>
  );

  return (
    <article
      className={`card${hot ? ' hot' : ''}${selected ? ' sel' : ''}`}
      data-task-id={task.id}
      tabIndex={0}
      role="button"
      aria-label={`${task.t}, ${['To do', 'In progress', 'Done'][task.c]}, ${task.w === 'DU' ? me.first + ' ' + me.last : people[task.w]?.name ?? task.w}. Enter to open, left and right arrows to move`}
    >
      <small className="m">
        <span className="tag" title={taskLabel(projectKey, task.id)}>
          <bdi>{taskLabel(projectKey, task.id)}</bdi>
        </span>
        <span className={`p ${task.p}`}>{task.p}</span>
        <span className={`bx${task.c === 2 ? ' y' : ''}`}>
          <CheckIcon />
        </span>
      </small>
      <b>{task.t}</b>
      {showInlineChecklist ? (
        <>
          {countBadges}
          {task.ck.map(([text, done], i) => (
            <p className={`ck${done ? ' y' : ''}`} key={i}>
              <span className={`bx${done ? ' y' : ''}`}>
                <CheckIcon />
              </span>
              <span>{text}</span>
            </p>
          ))}
          <div>
            <span className="av" style={{ background: avatarColor }}>
              {avatarInitials}
            </span>
            <span className="nm">{assigneeName}</span>
            {due}
          </div>
        </>
      ) : (
        <>
          <div className="r1">
            {countBadges}
            {due}
          </div>
          <div>
            <span className="av" style={{ background: avatarColor }}>
              {avatarInitials}
            </span>
            <span className="nm">{assigneeName}</span>
          </div>
        </>
      )}
    </article>
  );
}
