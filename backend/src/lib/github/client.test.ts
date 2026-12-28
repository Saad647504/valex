import { generateKeyPairSync } from 'crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nodeHttpFetch } from '@/testSupport/aiStandIn';
import { startGithubStandIn, type GithubStandIn } from '@/testSupport/githubStandIn';
import {
  GithubApiError,
  clearInstallationTokenCacheForTests,
  exchangeOAuthCode,
  getAuthenticatedGithubUser,
  getCommit,
  getInstallationAccessToken,
  getRepoById,
  getRepoDefaultBranch,
  listCommitsSince,
  listInstallationRepositoriesForUser,
  listPullRequestCommits,
  listUserInstallations,
} from './client';

// A throwaway keypair for signing the App JWT in these tests - the
// stand-in never checks it, but signAppJwt() still needs a real PEM to
// sign with, not a placeholder string.
const { privateKey: testPrivateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
});

let standIn: GithubStandIn;

beforeEach(async () => {
  standIn = await startGithubStandIn();
  globalThis.fetch = nodeHttpFetch as unknown as typeof fetch;
  clearInstallationTokenCacheForTests();
});

afterEach(async () => {
  await standIn.close();
});

function githubEnv(overrides: Partial<{ clientId: string; clientSecret: string; privateKey: string }> = {}) {
  return {
    apiBaseUrl: standIn.url,
    oauthBaseUrl: standIn.url,
    clientId: overrides.clientId ?? 'Iv1.test',
    clientSecret: overrides.clientSecret ?? 'test-secret',
    privateKey: overrides.privateKey ?? null,
  };
}

describe('getInstallationAccessToken', () => {
  it('mints a token for a known installation', async () => {
    standIn.world.installationTokens['42'] = 'ghs_minted-token';
    const token = await getInstallationAccessToken({ apiBaseUrl: standIn.url, clientId: 'Iv1.test', privateKey: testPrivateKey }, '42');
    expect(token).toBe('ghs_minted-token');
  });

  it('caches and reuses the token without a second request', async () => {
    standIn.world.installationTokens['42'] = 'ghs_minted-token';
    const env = { apiBaseUrl: standIn.url, clientId: 'Iv1.test', privateKey: testPrivateKey };
    await getInstallationAccessToken(env, '42');
    const countAfterFirst = standIn.world.requests.length;
    await getInstallationAccessToken(env, '42');
    expect(standIn.world.requests.length).toBe(countAfterFirst);
  });

  it('throws GithubApiError for a revoked/unknown installation', async () => {
    standIn.world.revokedInstallations.add('99');
    await expect(getInstallationAccessToken({ apiBaseUrl: standIn.url, clientId: 'Iv1.test', privateKey: testPrivateKey }, '99')).rejects.toThrow(GithubApiError);
  });
});

describe('exchangeOAuthCode', () => {
  it('exchanges a known code for its user access token', async () => {
    standIn.world.oauthCodes['code-123'] = 'ghu_user-token';
    const result = await exchangeOAuthCode(githubEnv(), 'code-123', 'https://valex.example/callback');
    expect(result.accessToken).toBe('ghu_user-token');
  });

  it('throws for an unknown or already-used code', async () => {
    await expect(exchangeOAuthCode(githubEnv(), 'never-issued', 'https://valex.example/callback')).rejects.toThrow(GithubApiError);
  });
});

describe('getAuthenticatedGithubUser / listUserInstallations / listInstallationRepositoriesForUser', () => {
  it('reads the signed-in user, their installations, and the repositories visible through one', async () => {
    standIn.world.users['ghu_anna'] = { id: 501, login: 'anna-gh' };
    standIn.world.userInstallations['ghu_anna'] = [{ id: 42, accountLogin: 'anna-org', appId: 7 }];
    standIn.world.userInstallationRepos['ghu_anna:42'] = [{ id: 900, fullName: 'anna-org/valex-demo' }];

    const user = await getAuthenticatedGithubUser(githubEnv(), 'ghu_anna');
    expect(user).toEqual({ id: 501, login: 'anna-gh' });

    const installations = await listUserInstallations(githubEnv(), 'ghu_anna');
    expect(installations).toEqual([{ id: 42, accountLogin: 'anna-org', appId: 7 }]);

    const repos = await listInstallationRepositoriesForUser(githubEnv(), 'ghu_anna', 42);
    expect(repos).toEqual([{ id: 900, fullName: 'anna-org/valex-demo' }]);
  });

  it('a stranger with no linked token sees no installations, never another person\'s', async () => {
    standIn.world.userInstallations['ghu_anna'] = [{ id: 42, accountLogin: 'anna-org', appId: 7 }];
    const installations = await listUserInstallations(githubEnv(), 'ghu_ben');
    expect(installations).toEqual([]);
  });
});

describe('getRepoDefaultBranch / listCommitsSince / getCommit / listPullRequestCommits', () => {
  it('reads the default branch', async () => {
    standIn.world.repos['anna-org/valex-demo'] = { defaultBranch: 'main' };
    const branch = await getRepoDefaultBranch(githubEnv(), 'ghs_token', 'anna-org', 'valex-demo');
    expect(branch).toBe('main');
  });

  it('lists commits since a given point, newest-matching first as the stand-in returns them', async () => {
    standIn.world.repos['anna-org/valex-demo'] = { defaultBranch: 'main' };
    standIn.world.commitsByRepo['anna-org/valex-demo'] = [
      { sha: 'sha1', message: 'fixes FT-1', authorName: 'Anna', authorEmail: 'anna@example.com', authorLogin: 'anna-gh', authorGithubId: 501, date: '2026-12-20T00:00:00Z', url: 'https://github.com/x/1' },
      { sha: 'sha2', message: 'fixes FT-2', authorName: 'Ben', authorEmail: 'ben@example.com', authorLogin: 'ben-gh', authorGithubId: 502, date: '2026-12-26T00:00:00Z', url: 'https://github.com/x/2' },
    ];

    const all = await listCommitsSince(githubEnv(), 'ghs_token', 'anna-org', 'valex-demo', { sha: 'main' });
    expect(all.map((c) => c.sha)).toEqual(['sha1', 'sha2']);

    const sinceLater = await listCommitsSince(githubEnv(), 'ghs_token', 'anna-org', 'valex-demo', { sha: 'main', since: '2026-12-25T00:00:00Z' });
    expect(sinceLater.map((c) => c.sha)).toEqual(['sha2']);
  });

  it('reads a single commit by sha', async () => {
    standIn.world.repos['anna-org/valex-demo'] = { defaultBranch: 'main' };
    standIn.world.commitsByRepo['anna-org/valex-demo'] = [
      { sha: 'sha1', message: 'fixes FT-1', authorName: 'Anna', authorEmail: 'anna@example.com', authorLogin: 'anna-gh', authorGithubId: 501, date: '2026-12-20T00:00:00Z', url: 'https://github.com/x/1' },
    ];
    const commit = await getCommit(githubEnv(), 'ghs_token', 'anna-org', 'valex-demo', 'sha1');
    expect(commit).toMatchObject({ sha: 'sha1', message: 'fixes FT-1', authorLogin: 'anna-gh' });
  });

  it('uses the committer date, not the author date - an amended or rebased commit keeps its original author date', async () => {
    standIn.world.repos['anna-org/valex-demo'] = { defaultBranch: 'main' };
    standIn.world.commitsByRepo['anna-org/valex-demo'] = [
      {
        sha: 'sha-amended',
        message: 'fixes FT-1',
        authorName: 'Anna',
        authorEmail: 'anna@example.com',
        authorLogin: 'anna-gh',
        authorGithubId: 501,
        date: '2026-01-01T00:00:00Z',
        committerDate: '2026-12-26T00:00:00Z',
        url: 'https://github.com/x/1',
      },
    ];
    const commit = await getCommit(githubEnv(), 'ghs_token', 'anna-org', 'valex-demo', 'sha-amended');
    expect(commit.committedAt).toBe('2026-12-26T00:00:00Z');
  });

  it('lists a pull request\'s own commits, independent of what the repo-wide commits list has', async () => {
    standIn.world.pullCommits['anna-org/valex-demo/7'] = [
      { sha: 'original-sha', message: 'fixes FT-3', authorName: 'Ben', authorEmail: 'ben@example.com', authorLogin: 'ben-gh', authorGithubId: 502, date: '2026-12-26T00:00:00Z', url: 'https://github.com/x/3' },
    ];
    const commits = await listPullRequestCommits(githubEnv(), 'ghs_token', 'anna-org', 'valex-demo', 7);
    expect(commits.map((c) => c.sha)).toEqual(['original-sha']);
  });

  it('throws GithubApiError for a repository that no longer exists (renamed/deleted/access removed)', async () => {
    await expect(getRepoDefaultBranch(githubEnv(), 'ghs_token', 'anna-org', 'gone')).rejects.toThrow(GithubApiError);
  });

  it('looks a repository up by its immutable id, reflecting a rename the stored full_name would have missed', async () => {
    standIn.world.reposById[900] = { fullName: 'anna-org/renamed-repo', defaultBranch: 'main' };
    const repo = await getRepoById(githubEnv(), 'ghs_token', 900);
    expect(repo).toEqual({ fullName: 'anna-org/renamed-repo', defaultBranch: 'main' });
  });

  it('throws GithubApiError for an unknown repository id', async () => {
    await expect(getRepoById(githubEnv(), 'ghs_token', 404404)).rejects.toThrow(GithubApiError);
  });
});

describe('pagination - more than one page of installations, repositories or commits', () => {
  it('reads every installation past the first page of 100', async () => {
    standIn.world.userInstallations['ghu_many'] = Array.from({ length: 101 }, (_, i) => ({ id: i + 1, accountLogin: `org-${i + 1}`, appId: 1 }));
    const installations = await listUserInstallations(githubEnv(), 'ghu_many');
    expect(installations).toHaveLength(101);
    expect(installations.map((i) => i.id)).toEqual(Array.from({ length: 101 }, (_, i) => i + 1));
  });

  it('reads every repository past the first page of 100', async () => {
    standIn.world.userInstallationRepos['ghu_many:42'] = Array.from({ length: 150 }, (_, i) => ({ id: i + 1, fullName: `org/repo-${i + 1}` }));
    const repos = await listInstallationRepositoriesForUser(githubEnv(), 'ghu_many', 42);
    expect(repos).toHaveLength(150);
  });

  it('reads every commit past the first page, in a since query', async () => {
    standIn.world.repos['anna-org/valex-demo'] = { defaultBranch: 'main' };
    standIn.world.commitsByRepo['anna-org/valex-demo'] = Array.from({ length: 120 }, (_, i) => ({
      sha: `sha-${i + 1}`,
      message: `commit ${i + 1}`,
      authorName: 'Anna',
      authorEmail: 'anna@example.com',
      authorLogin: 'anna-gh',
      authorGithubId: 501,
      date: new Date(2026, 0, 1 + i).toISOString(),
      url: `https://github.com/x/${i + 1}`,
    }));
    const commits = await listCommitsSince(githubEnv(), 'ghs_token', 'anna-org', 'valex-demo', { sha: 'main' });
    expect(commits).toHaveLength(120);
    expect(commits[0].sha).toBe('sha-1');
    expect(commits[119].sha).toBe('sha-120');
  });
});

describe('GithubApiError.rateLimited', () => {
  it('is true for a 429', async () => {
    standIn.world.forceNextResponse = { status: 429, body: { message: 'rate limited' } };
    const err: GithubApiError = await getRepoDefaultBranch(githubEnv(), 'ghs_token', 'anna-org', 'valex-demo').catch((e) => e);
    expect(err).toBeInstanceOf(GithubApiError);
    expect(err.rateLimited).toBe(true);
  });

  it('is true for a 403 with X-RateLimit-Remaining: 0', async () => {
    standIn.world.forceNextResponse = { status: 403, headers: { 'X-RateLimit-Remaining': '0' }, body: { message: 'rate limited' } };
    const err: GithubApiError = await getRepoDefaultBranch(githubEnv(), 'ghs_token', 'anna-org', 'valex-demo').catch((e) => e);
    expect(err.rateLimited).toBe(true);
  });

  it('is true for any response carrying Retry-After', async () => {
    standIn.world.forceNextResponse = { status: 403, headers: { 'Retry-After': '30' }, body: { message: 'rate limited' } };
    const err: GithubApiError = await getRepoDefaultBranch(githubEnv(), 'ghs_token', 'anna-org', 'valex-demo').catch((e) => e);
    expect(err.rateLimited).toBe(true);
  });

  it('is false for a genuine 404 - access actually gone, not throttled', async () => {
    const err: GithubApiError = await getRepoDefaultBranch(githubEnv(), 'ghs_token', 'anna-org', 'gone').catch((e) => e);
    expect(err.rateLimited).toBe(false);
  });
});
