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

  return {
    databaseUrl,
    jwtSecret,
    jwtExpiresIn: source.JWT_EXPIRES_IN || '7d',
    port: Number(source.PORT) || 5001,
    nodeEnv,
    corsOrigins: (source.CORS_ORIGIN || 'http://localhost:3000')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    trustProxyHops: Number.isInteger(Number(source.TRUST_PROXY_HOPS)) ? Number(source.TRUST_PROXY_HOPS) : 1,
    relaxedTestRateLimits: nodeEnv !== 'production' && source.RELAXED_TEST_RATE_LIMITS === '1',
  };
}
