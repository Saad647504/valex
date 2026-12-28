import type { Prisma, TaskStatus } from '@prisma/client';
import { recordActivity } from '@/lib/activity';
import { resolveCardPosition } from '@/lib/cardOrder';
import { resolveTaskStatusChange } from '@/lib/taskStatus';
import { GITHUB_SYSTEM_ACTOR_ID } from './systemActor';
import { parseTaskReferences } from './taskRefs';
import type { GithubCommitRef } from './client';

export interface LinkCommitsParams {
  projectId: string;
  projectKey: string;
  /**
   * Only on the default branch, or a merged pull request, does a
   * "fixes"-style reference actually finish its task now (BUILD.md
   * Phase 4 point 4) - false just links the commit to its task(s)
   * without moving anything.
   */
  reachedDefaultBranch: boolean;
  /** In the order they were made - oldest first, so a later commit's finish always wins if two name the same task. */
  commits: GithubCommitRef[];
}

/** One task actually finished - the caller emits `task-moved` for this, after the transaction that produced it has committed. */
export interface FinishedTaskEvent {
  task: { id: string; title: string; number: number; status: TaskStatus; columnId: string; completedAt: Date | null; assignee: { id: string; firstName: string; lastName: string; avatar: string | null } | null };
  fromColumn: string;
  toColumn: string;
}

export interface RecordCommitsResult {
  finishedTasks: FinishedTaskEvent[];
  /** True once anything at all was created or changed - the caller broadcasts `github-connection-updated` only when there's actually something new to show (review point 4). */
  recordedAnything: boolean;
}

/**
 * The one place both the push webhook handler and the catch-up poller
 * (and the merged-pull-request handler, via its own authoritative
 * commit list) funnel through - so "finish a task" means exactly one
 * thing everywhere, with exactly one idempotency guarantee: a given
 * (commit, task) pair can finish that task at most once, ever, no
 * matter how many times the same commit is seen again later (point 3).
 *
 * Must run inside a transaction - the commit/link rows, the task's
 * move, and the activity describing it all commit together or not at
 * all (BUILD.md Phase 2 point 6). Never touches sockets itself: the
 * caller emits `task-moved` (and `github-connection-updated`) only
 * once that transaction has actually committed, never from inside it
 * (review point 4) - a transaction that later rolls back must never
 * have told anyone's browser it happened.
 */
export async function recordCommitsAndFinishTasks(tx: Prisma.TransactionClient, params: LinkCommitsParams): Promise<RecordCommitsResult> {
  const { projectId, projectKey, reachedDefaultBranch, commits } = params;
  const finishedTasks: FinishedTaskEvent[] = [];
  let recordedAnything = false;

  for (const commit of commits) {
    const refs = parseTaskReferences(commit.message, projectKey);
    if (refs.length === 0) continue; // Nothing to link - this commit mentions no task at all, so it's never stored.

    const commitDate = new Date(commit.committedAt);
    // Allows 5 minutes either way for clock drift between the
    // committer's machine and this server - the commit's own date
    // comes from whichever clock made it, not ours.
    const commitDateWithSkew = new Date(commitDate.getTime() + 5 * 60 * 1000);
    const tasks = await tx.task.findMany({
      // createdAt <= commitDate (plus skew): a task created well after
      // this commit was made can never be the one its author meant -
      // task numbers are never reused, so if that number existed back
      // then it would already be in range; one created later is a
      // coincidence, not a match.
      where: { projectId, number: { in: refs.map((r) => r.taskNumber) }, createdAt: { lte: commitDateWithSkew } },
    });
    const taskByNumber = new Map(tasks.map((t) => [t.number, t]));
    const matchedRefs = refs.filter((r) => taskByNumber.has(r.taskNumber));
    if (matchedRefs.length === 0) continue; // Every number it named is unknown in this project (or didn't exist yet).

    const existingCommit = await tx.githubCommit.findUnique({ where: { projectId_sha: { projectId, sha: commit.sha } } });
    const githubCommit =
      existingCommit ??
      (await tx.githubCommit.create({
        data: {
          projectId,
          sha: commit.sha,
          message: commit.message,
          authorName: commit.authorName,
          authorGithubLogin: commit.authorLogin,
          url: commit.url,
          committedAt: commitDate,
          // Deprecated convenience field (see schema.prisma) - set once,
          // to the first task this commit ever named, never touched again.
          taskId: taskByNumber.get(matchedRefs[0].taskNumber)!.id,
        },
      }));
    if (!existingCommit) recordedAnything = true;

    const authorUserId = commit.authorGithubId ? await findProjectMemberByGithubId(tx, projectId, commit.authorGithubId) : null;

    for (const ref of matchedRefs) {
      const task = taskByNumber.get(ref.taskNumber)!;
      const link = await tx.githubCommitTask.findUnique({ where: { commitId_taskId: { commitId: githubCommit.id, taskId: task.id } } });

      if (link) {
        if (link.finishedTask) continue; // Already finished, once, ever - a redelivery or a later catch-up poll re-seeing this commit must never finish it again.
        if (!(reachedDefaultBranch && ref.finishes)) continue; // Still just a link - not yet time to finish.
        await tx.githubCommitTask.update({ where: { id: link.id }, data: { finishedTask: true } });
        const event = await finishTask(tx, { projectId, task, authorUserId, authorName: commit.authorName });
        if (event) finishedTasks.push(event);
        recordedAnything = true;
        continue;
      }

      const finishesNow = reachedDefaultBranch && ref.finishes;
      await tx.githubCommitTask.create({ data: { commitId: githubCommit.id, taskId: task.id, finishedTask: finishesNow } });
      recordedAnything = true;
      if (finishesNow) {
        const event = await finishTask(tx, { projectId, task, authorUserId, authorName: commit.authorName });
        if (event) finishedTasks.push(event);
      }
    }
  }

  return { finishedTasks, recordedAnything };
}

async function findProjectMemberByGithubId(tx: Prisma.TransactionClient, projectId: string, githubUserId: number): Promise<string | null> {
  const identity = await tx.githubIdentity.findUnique({ where: { githubUserId } });
  if (!identity) return null;

  const project = await tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true } });
  if (project?.ownerId === identity.userId) return identity.userId;

  const membership = await tx.projectMember.findUnique({ where: { userId_projectId: { userId: identity.userId, projectId } } });
  return membership ? identity.userId : null;
}

async function finishTask(
  tx: Prisma.TransactionClient,
  params: {
    projectId: string;
    task: { id: string; status: TaskStatus; title: string; columnId: string; number: number };
    authorUserId: string | null;
    authorName: string;
  }
): Promise<FinishedTaskEvent | null> {
  const { projectId, task, authorUserId, authorName } = params;
  if (task.status === 'DONE') return null; // Already done (by a person, or by an earlier commit) - nothing left to move.

  const doneColumn = await tx.column.findFirst({ where: { projectId, isDefault: true } });
  if (!doneColumn) return null; // No Done column on this project (shouldn't happen) - leave the task where it is rather than guessing one.

  const { status, completedAt } = resolveTaskStatusChange({ existingStatus: task.status, columnName: doneColumn.name });
  const position = await resolveCardPosition(tx, doneColumn.id, undefined, task.id);

  const updated = await tx.task.update({
    where: { id: task.id },
    data: { columnId: doneColumn.id, position, status, completedAt },
    include: { assignee: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
  });

  const actorId = authorUserId ?? GITHUB_SYSTEM_ACTOR_ID;
  await recordActivity(tx, {
    projectId,
    actorId,
    type: 'TASK_FINISHED_BY_COMMIT',
    description: `finished "${updated.title}" with a commit`,
    taskId: updated.id,
    data: { authorName },
  });

  return { task: updated, fromColumn: task.columnId, toColumn: doneColumn.id };
}
