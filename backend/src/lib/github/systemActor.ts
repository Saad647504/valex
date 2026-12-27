/**
 * The one "GitHub" placeholder account (migration
 * 20261227203611_github_system_actor) that a commit-finished task's
 * activity is attributed to when its author isn't linked to a project
 * member (lib/github/linkCommits.ts, matching only through
 * GithubIdentity - never a commit's free-text name or email, per
 * BUILD.md Phase 4 point 8).
 */
export const GITHUB_SYSTEM_ACTOR_ID = 'system-github-actor';
