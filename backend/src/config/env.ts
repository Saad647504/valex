import { createHash } from 'crypto';

/**
 * JWT secrets committed to this repo's history and publicly exposed since.
 * Never compare against the plaintext (that would mean keeping a second
 * copy of a compromised secret in the source) - compare SHA-256 hashes
 * instead, which tell us if someone reused one without ever storing the
 * value this check is looking for.
 */
export const COMPROMISED_JWT_SECRET_SHA256_HASHES: readonly string[] = [
  '1cf05108fcc78b16d27c738477f334fea7be4fcbcaaac0b81c1d78da4df140a1', // exposed September 2025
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

  return {
    databaseUrl,
    jwtSecret,
    jwtExpiresIn: source.JWT_EXPIRES_IN || '7d',
    port: Number(source.PORT) || 5001,
    nodeEnv: source.NODE_ENV || 'development',
    corsOrigins: (source.CORS_ORIGIN || 'http://localhost:3000')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  };
}
