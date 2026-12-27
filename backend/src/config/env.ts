import { createHash } from 'crypto';

/**
 * JWT secrets committed to this repo's history and publicly exposed since.
 * Never compare against the plaintext (that would mean keeping a second
 * copy of a compromised secret in the source) - compare SHA-256 hashes
 * instead, which tell us if someone reused one without ever storing the
 * value this check is looking for.
 */
export const COMPROMISED_JWT_SECRET_SHA256_HASHES: readonly string[] = [
  '7cddbd9c1816b8c1d4bc8f588ac6bbe732edf0c859470038b3cda01384eb9e4c', // hardcoded in backend/src/ultra-minimal.js, commit f865fc3 - exposed since
];

const MIN_JWT_SECRET_LENGTH = 32;

export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export class EnvValidationError extends Error {}

export interface AppEnv {
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  port: number;
  nodeEnv: string;
  corsOrigins: string[];
  /**
   * How many reverse-proxy hops sit between the internet and this
   * process - passed straight to Express's `trust proxy` setting, which
   * is what makes `req.ip` (and anything keyed on it, like rate limits)
   * trustworthy. Render's web services sit behind exactly one proxy
   * (its edge/load balancer), which is the one hop that appends the
   * real connecting address to X-Forwarded-For - so the default of 1
   * takes that address and nothing further left, which a visitor could
   * have written into the header themselves. If Render ever puts an
   * extra hop in front (e.g. Cloudflare), this must become 2 - set
   * TRUST_PROXY_HOPS rather than editing code.
   */
  trustProxyHops: number;
  /**
   * Raises the signup and invite rate limits well past anything a real
   * visitor would ever need, so a CI run exercising many accounts and
   * invites in quick succession doesn't trip the same limits meant to
   * slow down real abuse. Only ever true when RELAXED_TEST_RATE_LIMITS=1
   * is explicitly set AND nodeEnv isn't 'production' - the var itself is
   * silently ignored in production, so a stray copy of it surviving in a
   * real deploy's environment can never raise the real limits there.
   */
  relaxedTestRateLimits: boolean;
  github: GithubEnv;
}

/**
 * Every field here is optional on purpose (BUILD.md Phase 4 point 11):
 * the server must still start, and "Connect GitHub" stays hidden for
 * real accounts, when none of this is configured - e.g. every CI run
 * and every local dev setup until the App actually exists. `enabled`
 * is the one thing routes/the frontend check; it's only true once every
 * other field is present.
 */
export interface GithubEnv {
  enabled: boolean;
  appId: string | null;
  // PEM, RS256 - signs the short-lived App JWT (lib/github/jwt.ts),
  // never an installation or user token, so no per-repo credential is
  // ever this long-lived.
  privateKey: string | null;
  clientId: string | null;
  clientSecret: string | null;
  webhookSecret: string | null;
  // The App's URL-safe name, e.g. "valex-tracker" - builds
  // https://github.com/apps/{slug}/installations/new, the "install the
  // app" link point 6 falls back to when no installation is visible yet.
  appSlug: string | null;
  // Both overridable so tests point them at a local stand-in instead of
  // the real GitHub (same reasoning as OPENAI_BASE_URL) - never set in
  // a real deployment.
  apiBaseUrl: string;
  oauthBaseUrl: string;
  /**
   * Where the single, fixed GitHub OAuth callback (`/app/github`) lives -
   * the server builds redirect_uri from this itself, never from
   * anything the browser sends (BUILD.md Phase 4 review point 1: GitHub
   * requires an exact match against the App's own registered Callback
   * URL, so letting a client pick one would just get it refused, or
   * worse, accepted for the wrong origin). Defaults to the frontend's
   * own CORS origin, which in every real deployment already is it;
   * FRONTEND_ORIGIN only exists to override that when it isn't.
   */
  frontendOrigin: string;
}

function loadGithubEnv(source: NodeJS.ProcessEnv, defaultFrontendOrigin: string): GithubEnv {
  const appId = source.GITHUB_APP_ID || null;
  // Render (and most hosts) can't store a literal newline in an env var
  // editor - the standard workaround is to escape it as the two
  // characters "\n" and unescape here.
  const privateKey = source.GITHUB_APP_PRIVATE_KEY ? source.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, '\n') : null;
  const clientId = source.GITHUB_APP_CLIENT_ID || null;
  const clientSecret = source.GITHUB_APP_CLIENT_SECRET || null;
  const webhookSecret = source.GITHUB_WEBHOOK_SECRET || null;
  const appSlug = source.GITHUB_APP_SLUG || null;

  return {
    enabled: Boolean(appId && privateKey && clientId && clientSecret && webhookSecret && appSlug),
    appId,
    privateKey,
    clientId,
    clientSecret,
    webhookSecret,
    appSlug,
    apiBaseUrl: source.GITHUB_API_BASE_URL || 'https://api.github.com',
    oauthBaseUrl: source.GITHUB_OAUTH_BASE_URL || 'https://github.com',
    frontendOrigin: source.FRONTEND_ORIGIN || defaultFrontendOrigin,
  };
}

/**
 * Validates process.env once at startup and returns a typed, trusted copy.
 * Throws instead of letting the server start with a configuration that
 * would be unsafe to run, rather than failing later on first use.
 */
export function loadEnv(
  source: NodeJS.ProcessEnv = process.env,
  compromisedHashes: readonly string[] = COMPROMISED_JWT_SECRET_SHA256_HASHES
): AppEnv {
  const databaseUrl = source.DATABASE_URL;
  if (!databaseUrl) {
    throw new EnvValidationError('DATABASE_URL is not set.');
  }

  const jwtSecret = source.JWT_SECRET;
  if (!jwtSecret) {
    throw new EnvValidationError('JWT_SECRET is not set.');
  }
  if (jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    throw new EnvValidationError(
      `JWT_SECRET is ${jwtSecret.length} characters; it must be at least ${MIN_JWT_SECRET_LENGTH}.`
    );
  }
  if (compromisedHashes.includes(sha256(jwtSecret))) {
    throw new EnvValidationError(
      'JWT_SECRET matches a value exposed in this repository\'s git history. ' +
        'It must never be used again - generate a new one, e.g. `openssl rand -base64 32`.'
    );
  }

  const nodeEnv = source.NODE_ENV || 'development';
  const corsOrigins = (source.CORS_ORIGIN || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    databaseUrl,
    jwtSecret,
    jwtExpiresIn: source.JWT_EXPIRES_IN || '7d',
    port: Number(source.PORT) || 5001,
    nodeEnv,
    corsOrigins,
    trustProxyHops: Number.isInteger(Number(source.TRUST_PROXY_HOPS)) ? Number(source.TRUST_PROXY_HOPS) : 1,
    relaxedTestRateLimits: nodeEnv !== 'production' && source.RELAXED_TEST_RATE_LIMITS === '1',
    github: loadGithubEnv(source, corsOrigins[0] || 'http://localhost:3000'),
  };
}
