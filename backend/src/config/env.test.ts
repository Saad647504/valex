import { describe, expect, it } from 'vitest';
import { loadEnv, EnvValidationError, sha256, COMPROMISED_JWT_SECRET_SHA256_HASHES } from './env';

const BASE = {
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/valex',
  JWT_SECRET: 'a'.repeat(40),
};

describe('loadEnv', () => {
  it('accepts a long secret that is not on the compromised list', () => {
    const env = loadEnv({ ...BASE });
    expect(env.jwtSecret).toBe(BASE.JWT_SECRET);
  });

  it('refuses a JWT secret shorter than 32 characters', () => {
    expect(() => loadEnv({ ...BASE, JWT_SECRET: 'short-secret-123' })).toThrow(EnvValidationError);
  });

  it('refuses a secret matching a known-compromised hash, even though it is long enough', () => {
    // A secret this test invents - never a real one - just to prove the
    // hash-blocklist mechanism itself rejects a match correctly.
    const fakeCompromisedSecret = 'f'.repeat(40);
    expect(fakeCompromisedSecret.length).toBeGreaterThanOrEqual(32);
    const fakeHash = sha256(fakeCompromisedSecret);

    expect(() => loadEnv({ ...BASE, JWT_SECRET: fakeCompromisedSecret }, [fakeHash])).toThrow(
      EnvValidationError
    );
    // A different secret of the same length isn't on that list and passes.
    expect(() => loadEnv({ ...BASE, JWT_SECRET: 'g'.repeat(40) }, [fakeHash])).not.toThrow();
  });

  it('ships with at least one real compromised hash in its default blocklist', () => {
    expect(COMPROMISED_JWT_SECRET_SHA256_HASHES.length).toBeGreaterThan(0);
    for (const hash of COMPROMISED_JWT_SECRET_SHA256_HASHES) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('refuses to start with no DATABASE_URL', () => {
    expect(() => loadEnv({ ...BASE, DATABASE_URL: '' })).toThrow(EnvValidationError);
  });

  it('refuses to start with no JWT_SECRET', () => {
    expect(() => loadEnv({ ...BASE, JWT_SECRET: '' })).toThrow(EnvValidationError);
  });
});
