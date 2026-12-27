import { createServer, type Server } from 'http';

/**
 * BUILD.md Phase 4 point 9: "a stand-in for GitHub's API... no test
 * calls it [the real GitHub]." One tiny HTTP server answers every path
 * lib/github/client.ts ever calls, on both the "api.github.com" and
 * "github.com" roles at once (their path namespaces never collide), so
 * a test can point GITHUB_API_BASE_URL and GITHUB_OAUTH_BASE_URL at the
 * same local, unbilled, fully-controlled address.
 *
 * Driven entirely by `world`, mutated by the test itself before and
 * between requests - nothing here is a fixed fixture.
 */
export interface GithubStandInWorld {
  /** installationId -> the installation access token this stand-in hands out for it. */
  installationTokens: Record<string, string>;
  /** oauth `code` -> the user access token exchanging it returns, or undefined to make the exchange fail. */
  oauthCodes: Record<string, string | undefined>;
  /** userAccessToken -> the authenticated user it belongs to. */
  users: Record<string, { id: number; login: string }>;
  /** userAccessToken -> which installations that user can see. */
  userInstallations: Record<string, Array<{ id: number; accountLogin: string; appId: number }>>;
  /** `${userAccessToken}:${installationId}` -> which repositories that user can see through that installation. */
  userInstallationRepos: Record<string, Array<{ id: number; fullName: string }>>;
  /** `${owner}/${repo}` -> repo metadata. */
  repos: Record<string, { defaultBranch: string }>;
  /** repositoryId -> the same repo's metadata, looked up by GitHub's immutable numeric id (renames don't change this key). */
  reposById: Record<number, { fullName: string; defaultBranch: string }>;
  /** `${owner}/${repo}` -> every commit on that repo, newest first, keyed additionally by sha for direct lookup. */
  commitsByRepo: Record<string, RawCommit[]>;
  /** `${owner}/${repo}/${pullNumber}` -> the commits belonging to that pull request. */
  pullCommits: Record<string, RawCommit[]>;
  /** Installation ids this stand-in refuses with a 404 (access removed/repository deleted - point 7). */
  revokedInstallations: Set<string>;
  /** Every request this stand-in received, for assertions about what was (or wasn't) called. */
  requests: Array<{ method: string; path: string; authorization: string | undefined }>;
}

export interface RawCommit {
  sha: string;
  message: string;
  authorName: string;
  authorEmail: string;
  authorLogin: string | null;
  authorGithubId: number | null;
  date: string;
  url: string;
}

export function freshGithubStandInWorld(): GithubStandInWorld {
  return {
    installationTokens: {},
    oauthCodes: {},
    users: {},
    userInstallations: {},
    userInstallationRepos: {},
    repos: {},
    reposById: {},
    commitsByRepo: {},
    pullCommits: {},
    revokedInstallations: new Set(),
    requests: [],
  };
}

function toApiShape(c: RawCommit) {
  return {
    sha: c.sha,
    html_url: c.url,
    commit: { message: c.message, author: { name: c.authorName, email: c.authorEmail, date: c.date } },
    author: c.authorLogin ? { id: c.authorGithubId, login: c.authorLogin } : null,
  };
}

export interface GithubStandIn {
  url: string;
  world: GithubStandInWorld;
  close: () => Promise<void>;
}

export async function startGithubStandIn(): Promise<GithubStandIn> {
  const world = freshGithubStandInWorld();

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const method = req.method ?? 'GET';
      const auth = req.headers.authorization;
      world.requests.push({ method, path: url.pathname, authorization: auth });

      const json = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };

      // POST /app/installations/:id/access_tokens
      const installMatch = /^\/app\/installations\/([^/]+)\/access_tokens$/.exec(url.pathname);
      if (method === 'POST' && installMatch) {
        const installationId = installMatch[1];
        if (world.revokedInstallations.has(installationId)) return json(404, { message: 'Not Found' });
        const token = world.installationTokens[installationId];
        if (!token) return json(404, { message: 'Not Found' });
        return json(201, { token, expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
      }

      // POST /login/oauth/access_token
      if (method === 'POST' && url.pathname === '/login/oauth/access_token') {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as { code?: string };
        const token = body.code ? world.oauthCodes[body.code] : undefined;
        if (!token) return json(400, { error: 'bad_verification_code' });
        return json(200, { access_token: token, token_type: 'bearer', scope: '' });
      }

      // GET /user
      if (method === 'GET' && url.pathname === '/user') {
        const user = auth ? world.users[auth.replace(/^Bearer /, '')] : undefined;
        if (!user) return json(401, { message: 'Bad credentials' });
        return json(200, user);
      }

      // GET /user/installations
      if (method === 'GET' && url.pathname === '/user/installations') {
        const token = auth?.replace(/^Bearer /, '') ?? '';
        const list = world.userInstallations[token] ?? [];
        return json(200, { total_count: list.length, installations: list.map((i) => ({ id: i.id, account: { login: i.accountLogin }, app_id: i.appId })) });
      }

      // GET /user/installations/:id/repositories
      const userReposMatch = /^\/user\/installations\/(\d+)\/repositories$/.exec(url.pathname);
      if (method === 'GET' && userReposMatch) {
        const token = auth?.replace(/^Bearer /, '') ?? '';
        const list = world.userInstallationRepos[`${token}:${userReposMatch[1]}`] ?? [];
        return json(200, { total_count: list.length, repositories: list.map((r) => ({ id: r.id, full_name: r.fullName })) });
      }

      // GET /repos/:owner/:repo
      const repoMatch = /^\/repos\/([^/]+)\/([^/]+)$/.exec(url.pathname);
      if (method === 'GET' && repoMatch) {
        const key = `${repoMatch[1]}/${repoMatch[2]}`;
        const repo = world.repos[key];
        if (!repo) return json(404, { message: 'Not Found' });
        return json(200, { default_branch: repo.defaultBranch });
      }

      // GET /repositories/:id - looked up by GitHub's immutable numeric id, survives a rename.
      const repoByIdMatch = /^\/repositories\/(\d+)$/.exec(url.pathname);
      if (method === 'GET' && repoByIdMatch) {
        const repo = world.reposById[Number(repoByIdMatch[1])];
        if (!repo) return json(404, { message: 'Not Found' });
        return json(200, { full_name: repo.fullName, default_branch: repo.defaultBranch });
      }

      // GET /repos/:owner/:repo/commits/:sha  (must come before the plain /commits match)
      const commitMatch = /^\/repos\/([^/]+)\/([^/]+)\/commits\/([^/?]+)$/.exec(url.pathname);
      if (method === 'GET' && commitMatch) {
        const key = `${commitMatch[1]}/${commitMatch[2]}`;
        const commit = (world.commitsByRepo[key] ?? []).find((c) => c.sha === commitMatch[3]);
        if (!commit) return json(404, { message: 'Not Found' });
        return json(200, toApiShape(commit));
      }

      // GET /repos/:owner/:repo/commits?sha=&since=
      const commitsMatch = /^\/repos\/([^/]+)\/([^/]+)\/commits$/.exec(url.pathname);
      if (method === 'GET' && commitsMatch) {
        const key = `${commitsMatch[1]}/${commitsMatch[2]}`;
        // A repo registered only by its numeric id (getRepoById's own
        // callers never populate `repos`, only `reposById`) is just as
        // real as one registered by owner/repo - both describe the same
        // repository, only looked up differently.
        const knownByEitherKey = key in world.repos || Object.values(world.reposById).some((r) => r.fullName === key);
        if (!knownByEitherKey) return json(404, { message: 'Not Found' });
        const since = url.searchParams.get('since');
        let list = world.commitsByRepo[key] ?? [];
        if (since) list = list.filter((c) => new Date(c.date).getTime() >= new Date(since).getTime());
        return json(200, list.map(toApiShape));
      }

      // GET /repos/:owner/:repo/pulls/:number/commits
      const pullCommitsMatch = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)\/commits$/.exec(url.pathname);
      if (method === 'GET' && pullCommitsMatch) {
        const key = `${pullCommitsMatch[1]}/${pullCommitsMatch[2]}/${pullCommitsMatch[3]}`;
        const list = world.pullCommits[key] ?? [];
        return json(200, list.map(toApiShape));
      }

      json(404, { message: 'no stand-in route for ' + method + ' ' + url.pathname });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('GitHub stand-in failed to bind a port.');

  return {
    url: `http://127.0.0.1:${address.port}`,
    world,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
