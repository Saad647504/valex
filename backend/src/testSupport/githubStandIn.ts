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
  requests: Array<{ method: string; path: string; query: string; authorization: string | undefined }>;
  /**
   * The single, exact Callback URL this stand-in has "registered" for
   * the app - as strict as real GitHub (BUILD.md Phase 4 review point
   * 1): both the human-facing authorize page and the token exchange
   * refuse any redirect_uri that isn't byte-identical to this.
   */
  registeredRedirectUri?: string;
  /**
   * Drives the human-facing GET /login/oauth/authorize page: clicking
   * its Authorize link mints a fresh one-time code bound to this user
   * access token, exactly like a real sign-in would - the test sets
   * this before driving a browser through the page, instead of having
   * to predict a code value it never gets to see in advance.
   */
  authorizeFlow?: { token: string };
  /**
   * When set, the very next request gets this response instead of
   * whatever its own route would normally answer, then clears itself -
   * a generic way to simulate GitHub's own rate limiting (a 429, or a
   * 403 with a zeroed X-RateLimit-Remaining or a Retry-After) without
   * a dedicated fixture for every endpoint that might hit one.
   */
  forceNextResponse?: { status: number; headers?: Record<string, string>; body?: unknown };
}

export interface RawCommit {
  sha: string;
  message: string;
  authorName: string;
  authorEmail: string;
  authorLogin: string | null;
  authorGithubId: number | null;
  /** The author date - unamended, matches the committer date. */
  date: string;
  /** Defaults to `date` - set this separately to simulate an amended/rebased commit, where the two genuinely differ. */
  committerDate?: string;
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

/**
 * Honors `page`/`per_page` and answers with a `Link: rel="next"` header
 * exactly like real GitHub, so a list longer than one page genuinely
 * requires a second request to see the rest - not a fixture of 101
 * items the client just happens to get in one response (BUILD.md Phase
 * 4 review point 5). The header's URL is absolute, built from the
 * request's own host, because the client follows it verbatim rather
 * than re-prefixing it with the base URL it already had.
 */
function paginate<T>(req: { headers: { host?: string } }, url: URL, items: T[]): { page: T[]; linkHeader: string | undefined } {
  const perPage = Math.max(1, Math.min(100, Number(url.searchParams.get('per_page')) || 30));
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  const start = (page - 1) * perPage;
  const slice = items.slice(start, start + perPage);
  if (start + perPage >= items.length) return { page: slice, linkHeader: undefined };

  const next = new URL(url.toString());
  next.searchParams.set('page', String(page + 1));
  next.searchParams.set('per_page', String(perPage));
  return { page: slice, linkHeader: `<http://${req.headers.host}${next.pathname}${next.search}>; rel="next"` };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toApiShape(c: RawCommit) {
  return {
    sha: c.sha,
    html_url: c.url,
    commit: { message: c.message, author: { name: c.authorName, email: c.authorEmail, date: c.date }, committer: { date: c.committerDate ?? c.date } },
    author: c.authorLogin ? { id: c.authorGithubId, login: c.authorLogin } : null,
  };
}

export interface GithubStandIn {
  url: string;
  world: GithubStandInWorld;
  close: () => Promise<void>;
}

/**
 * `port` lets a stand-alone process (tests/e2e's own control script,
 * which runs in a separate process from the Playwright test driving a
 * real browser against it) bind a fixed, predictable address instead
 * of the usual ephemeral one every vitest suite uses - 0 still means
 * "pick any free port", same as before.
 */
export async function startGithubStandIn(port = 0): Promise<GithubStandIn> {
  const world = freshGithubStandInWorld();

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const method = req.method ?? 'GET';
      const auth = req.headers.authorization;
      world.requests.push({ method, path: url.pathname, query: url.search, authorization: auth });

      if (world.forceNextResponse) {
        const forced = world.forceNextResponse;
        world.forceNextResponse = undefined;
        res.writeHead(forced.status, { 'Content-Type': 'application/json', ...forced.headers });
        res.end(JSON.stringify(forced.body ?? { message: 'forced response' }));
        return;
      }

      const json = (status: number, body: unknown, headers?: Record<string, string>) => {
        res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
        res.end(JSON.stringify(body));
      };
      const html = (status: number, body: string) => {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(body);
      };
      const redirect = (location: string) => {
        res.writeHead(302, { Location: location });
        res.end();
      };

      // A remote-control hatch, only ever useful when this stand-in is
      // running as its own separate process (tests/e2e's own control
      // script) rather than in-process inside a vitest run, which just
      // mutates `world` directly and never needs this: one level deep,
      // an object value is merged key-by-key into the existing one
      // (so setting `users` twice adds to it instead of replacing it),
      // anything else (a string, an array, a whole new object shape)
      // replaces the field outright. "__" never collides with a real
      // GitHub path.
      if (method === 'POST' && url.pathname === '/__control__/merge') {
        const patch = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>;
        const mutableWorld = world as unknown as Record<string, unknown>;
        for (const [key, value] of Object.entries(patch)) {
          const existing = mutableWorld[key];
          const bothPlainObjects = isPlainObject(value) && isPlainObject(existing);
          if (bothPlainObjects) Object.assign(existing as object, value);
          else mutableWorld[key] = value;
        }
        return json(200, { ok: true });
      }

      // POST /app/installations/:id/access_tokens
      const installMatch = /^\/app\/installations\/([^/]+)\/access_tokens$/.exec(url.pathname);
      if (method === 'POST' && installMatch) {
        const installationId = installMatch[1];
        if (world.revokedInstallations.has(installationId)) return json(404, { message: 'Not Found' });
        const token = world.installationTokens[installationId];
        if (!token) return json(404, { message: 'Not Found' });
        return json(201, { token, expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
      }

      // GET /login/oauth/authorize - the human-facing page a real
      // browser lands on and clicks through. As strict about
      // redirect_uri as real GitHub (review point 1): a mismatch is
      // refused outright, never redirected anywhere, since redirecting
      // to an unverified address would defeat the whole point of it.
      if (method === 'GET' && url.pathname === '/login/oauth/authorize') {
        const redirectUri = url.searchParams.get('redirect_uri') ?? '';
        const state = url.searchParams.get('state') ?? '';
        if (!world.registeredRedirectUri || redirectUri !== world.registeredRedirectUri) {
          return html(400, `<!DOCTYPE html><html><body><h1>redirect_uri mismatch</h1><p>The redirect_uri MUST match the registered callback URL for this application.</p></body></html>`);
        }
        const qs = new URLSearchParams({ redirect_uri: redirectUri, state }).toString();
        return html(
          200,
          `<!DOCTYPE html><html><body>
            <h1>Authorize this app</h1>
            <a href="/login/oauth/__authorize_confirm?${qs}" data-testid="authorize">Authorize</a>
            <a href="/login/oauth/__authorize_cancel?${qs}" data-testid="cancel">Cancel</a>
          </body></html>`
        );
      }

      if (method === 'GET' && url.pathname === '/login/oauth/__authorize_confirm') {
        const redirectUri = url.searchParams.get('redirect_uri') ?? '';
        const state = url.searchParams.get('state') ?? '';
        if (!world.registeredRedirectUri || redirectUri !== world.registeredRedirectUri) {
          return html(400, 'redirect_uri mismatch');
        }
        if (!world.authorizeFlow) return html(500, 'stand-in: world.authorizeFlow was never set');
        const code = `code-${Math.random().toString(36).slice(2)}`;
        world.oauthCodes[code] = world.authorizeFlow.token;
        return redirect(`${redirectUri}?${new URLSearchParams({ code, state })}`);
      }

      if (method === 'GET' && url.pathname === '/login/oauth/__authorize_cancel') {
        const redirectUri = url.searchParams.get('redirect_uri') ?? '';
        const state = url.searchParams.get('state') ?? '';
        return redirect(`${redirectUri}?${new URLSearchParams({ error: 'access_denied', state })}`);
      }

      // POST /login/oauth/access_token
      if (method === 'POST' && url.pathname === '/login/oauth/access_token') {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as { code?: string; redirect_uri?: string };
        // As strict as real GitHub at this step too (review point 1) -
        // a code minted for one redirect_uri must not be redeemable by
        // quoting a different one here.
        if (world.registeredRedirectUri && body.redirect_uri !== world.registeredRedirectUri) {
          return json(400, { error: 'redirect_uri_mismatch' });
        }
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
        const { page, linkHeader } = paginate(req, url, list);
        return json(
          200,
          { total_count: list.length, installations: page.map((i) => ({ id: i.id, account: { login: i.accountLogin }, app_id: i.appId })) },
          linkHeader ? { Link: linkHeader } : undefined
        );
      }

      // GET /user/installations/:id/repositories
      const userReposMatch = /^\/user\/installations\/(\d+)\/repositories$/.exec(url.pathname);
      if (method === 'GET' && userReposMatch) {
        const token = auth?.replace(/^Bearer /, '') ?? '';
        const list = world.userInstallationRepos[`${token}:${userReposMatch[1]}`] ?? [];
        const { page, linkHeader } = paginate(req, url, list);
        return json(200, { total_count: list.length, repositories: page.map((r) => ({ id: r.id, full_name: r.fullName })) }, linkHeader ? { Link: linkHeader } : undefined);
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
        const { page, linkHeader } = paginate(req, url, list);
        return json(200, page.map(toApiShape), linkHeader ? { Link: linkHeader } : undefined);
      }

      // GET /repos/:owner/:repo/pulls/:number/commits
      const pullCommitsMatch = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)\/commits$/.exec(url.pathname);
      if (method === 'GET' && pullCommitsMatch) {
        const key = `${pullCommitsMatch[1]}/${pullCommitsMatch[2]}/${pullCommitsMatch[3]}`;
        const list = world.pullCommits[key] ?? [];
        const { page, linkHeader } = paginate(req, url, list);
        return json(200, page.map(toApiShape), linkHeader ? { Link: linkHeader } : undefined);
      }

      json(404, { message: 'no stand-in route for ' + method + ' ' + url.pathname });
    });
  });

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('GitHub stand-in failed to bind a port.');

  return {
    url: `http://127.0.0.1:${address.port}`,
    world,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
