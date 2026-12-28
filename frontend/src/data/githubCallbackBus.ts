import type { GithubCallbackResult } from '@/lib/api';

/**
 * Hands a resolved GitHub callback off from the one fixed /app/github
 * page to whichever of BoardView or SettingsView the person actually
 * gets sent back to (BUILD.md Phase 4 review point 1) - a plain
 * in-memory slot, not React context or sessionStorage, since both
 * those views are already mounted (shell.tsx's "always mounted, hidden"
 * pattern) and the result only needs to survive the one navigate()
 * between the callback page and whichever view reads it.
 *
 * `peek`, not `take`, is how a view checks this - it doesn't know in
 * advance whether a given result is meant for it (an account-link
 * result and a project-connect result can both be pending in
 * principle), so it has to look before deciding whether to consume.
 */
let pending: GithubCallbackResult | null = null;

export function setPendingGithubCallback(result: GithubCallbackResult): void {
  pending = result;
}

export function peekPendingGithubCallback(): GithubCallbackResult | null {
  return pending;
}

export function takePendingGithubCallback(): GithubCallbackResult | null {
  const result = pending;
  pending = null;
  return result;
}
