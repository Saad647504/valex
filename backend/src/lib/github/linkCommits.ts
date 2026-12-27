import type { Prisma, TaskStatus } from '@prisma/client';
import type { Server as SocketIOServer } from 'socket.io';
import { recordActivity } from '@/lib/activity';
import { resolveCardPosition } from '@/lib/cardOrder';
import { taskLabel } from '@/lib/taskLabel';
import { resolveTaskStatusChange } from '@/lib/taskStatus';
import { emitToProject } from '@/realtime/socket';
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
 * all (BUILD.md Phase 2 point 6).
 */
export async function recordCommitsAndFinishTasks(tx: Prisma.TransactionClient, io: SocketIOServer | undefined, params: LinkCommitsParams): Promise<void> {
  const { projectId, projectKey, reachedDefaultBranch, commits } = params;

  for (const commit of commits) {
    const refs = parseTaskReferences(commit.message, projectKey);
    if (refs.length === 0) continue; // Nothing to link - this commit mentions no task at all, so it's never stored.

    const tasks = await tx.task.findMany({
      where: { projectId, number: { in: refs.map((r) => r.taskNumber) } },
    });
    const taskByNumber = new Map(tasks.map((t) => [t.number, t]));
    const matchedRefs = refs.filter((r) => taskByNumber.has(r.taskNumber));
    if (matchedRefs.length === 0) continue; // Every number it named is unknown in this project.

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
          committedAt: new Date(commit.committedAt),
          // Deprecated convenience field (see schema.prisma) - set once,
          // to the first task this commit ever named, never touched again.
          taskId: taskByNumber.get(matchedRefs[0].taskNumber)!.id,
        },
      }));

    const authorUserId = commit.authorGithubId ? await findProjectMemberByGithubId(tx, projectId, commit.authorGithubId) : null;

    for (const ref of matchedRefs) {
      const task = taskByNumber.get(ref.taskNumber)!;
      const link = await tx.githubCommitTask.findUnique({ where: { commitId_taskId: { commitId: githubCommit.id, taskId: task.id } } });

      if (link) {
        if (link.finishedTask) continue; // Already finished, once, ever - a redelivery or a later catch-up poll re-seeing this commit must never finish it again.
        if (!(reachedDefaultBranch && ref.finishes)) continue; // Still just a link - not yet time to finish.
        await tx.githubCommitTask.update({ where: { id: link.id }, data: { finishedTask: true } });
        await finishTask(tx, io, { projectId, projectKey, task, authorUserId, authorName: commit.authorName });
        continue;
      }

      const finishesNow = reachedDefaultBranch && ref.finishes;
      await tx.githubCommitTask.create({ data: { commitId: githubCommit.id, taskId: task.id, finishedTask: finishesNow } });
      if (finishesNow) await finishTask(tx, io, { projectId, projectKey, task, authorUserId, authorName: commit.authorName });
    }
  }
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
  io: SocketIOServer | undefined,
  params: {
    projectId: string;
    projectKey: string;
    task: { id: string; status: TaskStatus; title: string; columnId: string; number: number };
    authorUserId: string | null;
    authorName: string;
  }
): Promise<void> {
  const { projectId, projectKey, task, authorUserId, authorName } = params;
  if (task.status === 'DONE') return; // Already done (by a person, or by an earlier commit) - nothing left to move.

  const doneColumn = await tx.column.findFirst({ where: { projectId, isDefault: true } });
  if (!doneColumn) return; // No Done column on this project (shouldn't happen) - leave the task where it is rather than guessing one.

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

  const labeledTask = { ...updated, key: taskLabel({ key: projectKey }, updated) };
  emitToProject(io, projectId, 'task-moved', { task: labeledTask, fromColumn: task.columnId, toColumn: doneColumn.id });
}
