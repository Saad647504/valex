import type { GithubEnv } from '@/config/env';
import { signAppJwt } from './jwt';

/**
 * Anything GitHub's API answered that means "we can't do this right
 * now" - a 401/403 (access removed, token expired, wrong scopes) or a
 * 404 (installation, repository or PR gone) all collapse to this, so
 * routes can show the honest "access removed"/"renamed or deleted"
 * states (point 7) instead of a raw API error.
 */
export class GithubApiError extends Error {
  readonly status: number;
  /**
   * A 429, or a 403 GitHub's own rate limiting produced (its headers
   * say zero requests remain, or it gave a Retry-After) - never the
   * same thing as access actually being removed, so a caller must
   * never treat this the way it treats a real 401/403/404 (BUILD.md
   * Phase 4 review point 5: must not show "Access lost").
   */
  readonly rateLimited: boolean;
  constructor(status: number, message: string, rateLimited = false) {
    super(message);
    this.status = status;
    this.rateLimited = rateLimited;
  }
}

export interface GithubCommitRef {
  sha: string;
  message: string;
  authorName: string;
  authorEmail: string | null;
  authorLogin: string | null;
  // GitHub's own stable numeric id for the author - matched against
  // GithubIdentity.githubUserId to attribute a commit to a Valex
  // account (point 8). A login can be renamed; this can't.
  authorGithubId: number | null;
  url: string;
  committedAt: string;
}

export interface GithubInstallationSummary {
  id: number;
  accountLogin: string;
  appId: number;
}

export interface GithubRepoSummary {
  id: number;
  fullName: string;
}

const API_VERSION = '2026-03-10';

function isRateLimited(response: Response): boolean {
  return response.status === 429 || response.headers.get('retry-after') !== null || response.headers.get('x-ratelimit-remaining') === '0';
}

async function githubFetchRaw(url: string, init: RequestInit & { token: string; tokenScheme?: 'Bearer' | 'token' }): Promise<Response> {
  const { token, tokenScheme = 'Bearer', ...rest } = init;
  const response = await fetch(url, {
    ...rest,
    headers: {
      ...rest.headers,
      Authorization: `${tokenScheme} ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': API_VERSION,
    },
  });
  if (!response.ok) {
    // Never includes the token or the response body verbatim in the
    // thrown message - both can carry a secret or another person's
    // data, and this message is only ever logged, never shown to a
    // caller (point 10: never write tokens, keys or commit content to
    // the logs).
    throw new GithubApiError(response.status, `GitHub API ${url} answered ${response.status}`, isRateLimited(response));
  }
  return response;
}

async function githubFetch(baseUrl: string, path: string, init: RequestInit & { token: string; tokenScheme?: 'Bearer' | 'token' }): Promise<unknown> {
  const response = await githubFetchRaw(`${baseUrl}${path}`, init);
  if (response.status === 204) return null;
  return response.json();
}

/** The next page's full URL out of a GitHub `Link` response header, or null once there isn't one (RFC 5988). */
function nextPageUrl(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(',')) {
    const match = /<([^>]+)>\s*;\s*rel="next"/.exec(part.trim());
    if (match) return match[1];
  }
  return null;
}

/**
 * Follows every `rel="next"` page GitHub offers, not just the first -
 * a repository with more than 100 installations, repositories or
 * commits in range is real, and stopping at page one would silently
 * miss the rest (BUILD.md Phase 4 review point 5).
 */
async function githubFetchAllPages<Item>(
  baseUrl: string,
  path: string,
  init: RequestInit & { token: string; tokenScheme?: 'Bearer' | 'token' },
  extractItems: (body: unknown) => Item[]
): Promise<Item[]> {
  const items: Item[] = [];
  let url: string | null = `${baseUrl}${path}`;
  while (url) {
    const response: Response = await githubFetchRaw(url, init);
    const body: unknown = await response.json();
    items.push(...extractItems(body));
    url = nextPageUrl(response.headers.get('link'));
  }
  return items;
}

// ---- App-level: installation access tokens ----

interface CachedToken {
  token: string;
  expiresAt: number;
}

const installationTokenCache = new Map<string, CachedToken>();

/** Test-only: the real cache would otherwise leak a token across unrelated test cases that reuse the same installation id. */
export function clearInstallationTokenCacheForTests(): void {
  installationTokenCache.clear();
}

// Refreshed a bit before GitHub's own 1-hour expiry, never later -
// starting a slow operation at the 59m59s mark shouldn't risk the
// token expiring mid-request.
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;

/**
 * Mints (or reuses a cached, still-valid) installation access token -
 * the only credential ever used to call GitHub's API on this project's
 * behalf. Never persisted to the database; held in memory only, and
 * only for as long as it's actually valid.
 */
export async function getInstallationAccessToken(github: Pick<GithubEnv, 'apiBaseUrl' | 'clientId' | 'privateKey'>, installationId: string): Promise<string> {
  const cached = installationTokenCache.get(installationId);
  if (cached && cached.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()) return cached.token;

  if (!github.clientId || !github.privateKey) throw new GithubApiError(500, 'GitHub App is not configured.');
  const appJwt = signAppJwt(github.clientId, github.privateKey);
  const body = (await githubFetch(github.apiBaseUrl, `/app/installations/${installationId}/access_tokens`, {
    method: 'POST',
    token: appJwt,
  })) as { token: string; expires_at: string };

  installationTokenCache.set(installationId, { token: body.token, expiresAt: new Date(body.expires_at).getTime() });
  return body.token;
}

// ---- User-to-server: the connect/link OAuth flow ----

export interface GithubUserAccessToken {
  accessToken: string;
}

/** Exchanges a one-time `code` for a user access token - used once, immediately, then discarded (never stored; point 5). */
export async function exchangeOAuthCode(
  github: Pick<GithubEnv, 'oauthBaseUrl' | 'clientId' | 'clientSecret'>,
  code: string,
  redirectUri: string
): Promise<GithubUserAccessToken> {
  const response = await fetch(`${github.oauthBaseUrl}/login/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: github.clientId,
      client_secret: github.clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!response.ok || !body.access_token) {
    throw new GithubApiError(response.status || 400, body.error || 'GitHub did not return an access token.');
  }
  return { accessToken: body.access_token };
}

export async function getAuthenticatedGithubUser(github: Pick<GithubEnv, 'apiBaseUrl'>, userAccessToken: string): Promise<{ id: number; login: string }> {
  const body = (await githubFetch(github.apiBaseUrl, '/user', { token: userAccessToken })) as { id: number; login: string };
  return { id: body.id, login: body.login };
}

export async function listUserInstallations(github: Pick<GithubEnv, 'apiBaseUrl'>, userAccessToken: string): Promise<GithubInstallationSummary[]> {
  const installations = await githubFetchAllPages<{ id: number; account: { login: string } | null; app_id: number }>(
    github.apiBaseUrl,
    '/user/installations?per_page=100',
    { token: userAccessToken },
    (body) => (body as { installations: Array<{ id: number; account: { login: string } | null; app_id: number }> }).installations
  );
  return installations.map((i) => ({ id: i.id, accountLogin: i.account?.login ?? '', appId: i.app_id }));
}

export async function listInstallationRepositoriesForUser(
  github: Pick<GithubEnv, 'apiBaseUrl'>,
  userAccessToken: string,
  installationId: number
): Promise<GithubRepoSummary[]> {
  const repos = await githubFetchAllPages<{ id: number; full_name: string }>(
    github.apiBaseUrl,
    `/user/installations/${installationId}/repositories?per_page=100`,
    { token: userAccessToken },
    (body) => (body as { repositories: Array<{ id: number; full_name: string }> }).repositories
  );
  return repos.map((r) => ({ id: r.id, fullName: r.full_name }));
}

// ---- Installation-token-authenticated: reading repository data ----

function toCommitRef(raw: {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; email: string; date: string }; committer: { date: string } | null };
  author: { id: number; login: string } | null;
}): GithubCommitRef {
  return {
    sha: raw.sha,
    message: raw.commit.message,
    authorName: raw.commit.author?.name ?? 'Unknown',
    authorEmail: raw.commit.author?.email ?? null,
    authorLogin: raw.author?.login ?? null,
    authorGithubId: raw.author?.id ?? null,
    url: raw.html_url,
    // The committer date, not the author's - "git commit --amend" and a
    // rebase both keep the original author date untouched, so a commit
    // amended after the fact to mention a task would otherwise look
    // older than it actually is.
    committedAt: raw.commit.committer?.date ?? raw.commit.author?.date ?? new Date().toISOString(),
  };
}

export async function getRepoDefaultBranch(github: Pick<GithubEnv, 'apiBaseUrl'>, installationToken: string, owner: string, repo: string): Promise<string> {
  const body = (await githubFetch(github.apiBaseUrl, `/repos/${owner}/${repo}`, { token: installationToken })) as { default_branch: string };
  return body.default_branch;
}

/**
 * Looked up by GitHub's own immutable numeric id, not by owner/repo
 * name - the only way to notice a rename rather than just losing the
 * connection to it (point 1/7: "repository renamed" is an honest state,
 * not a broken one).
 */
export async function getRepoById(github: Pick<GithubEnv, 'apiBaseUrl'>, installationToken: string, repositoryId: number): Promise<{ fullName: string; defaultBranch: string }> {
  const body = (await githubFetch(github.apiBaseUrl, `/repositories/${repositoryId}`, { token: installationToken })) as { full_name: string; default_branch: string };
  return { fullName: body.full_name, defaultBranch: body.default_branch };
}

export async function listCommitsSince(
  github: Pick<GithubEnv, 'apiBaseUrl'>,
  installationToken: string,
  owner: string,
  repo: string,
  params: { sha: string; since?: string }
): Promise<GithubCommitRef[]> {
  const query = new URLSearchParams({ sha: params.sha, per_page: '100' });
  if (params.since) query.set('since', params.since);
  const commits = await githubFetchAllPages<Parameters<typeof toCommitRef>[0]>(
    github.apiBaseUrl,
    `/repos/${owner}/${repo}/commits?${query}`,
    { token: installationToken },
    (body) => body as Parameters<typeof toCommitRef>[0][]
  );
  return commits.map(toCommitRef);
}

export async function getCommit(github: Pick<GithubEnv, 'apiBaseUrl'>, installationToken: string, owner: string, repo: string, sha: string): Promise<GithubCommitRef> {
  const body = (await githubFetch(github.apiBaseUrl, `/repos/${owner}/${repo}/commits/${sha}`, { token: installationToken })) as Parameters<typeof toCommitRef>[0];
  return toCommitRef(body);
}

/**
 * The authoritative list of commits that belong to a pull request,
 * regardless of merge strategy - a squash or rebase merge gives the
 * default branch a brand new SHA, so matching a merged PR's commits by
 * the merge push's own SHA would miss almost every real-world merge.
 */
export async function listPullRequestCommits(
  github: Pick<GithubEnv, 'apiBaseUrl'>,
  installationToken: string,
  owner: string,
  repo: string,
  pullNumber: number
): Promise<GithubCommitRef[]> {
  const commits = await githubFetchAllPages<Parameters<typeof toCommitRef>[0]>(
    github.apiBaseUrl,
    `/repos/${owner}/${repo}/pulls/${pullNumber}/commits?per_page=100`,
    { token: installationToken },
    (body) => body as Parameters<typeof toCommitRef>[0][]
  );
  return commits.map(toCommitRef);
}
