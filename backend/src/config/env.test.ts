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

  describe('github', () => {
    const GITHUB_VARS = {
      GITHUB_APP_ID: '123456',
      GITHUB_APP_PRIVATE_KEY: '-----BEGIN RSA PRIVATE KEY-----\\nabc\\ndef\\n-----END RSA PRIVATE KEY-----\\n',
      GITHUB_APP_CLIENT_ID: 'Iv1.abc123',
      GITHUB_APP_CLIENT_SECRET: 'a-secret',
      GITHUB_WEBHOOK_SECRET: 'a-webhook-secret',
      GITHUB_APP_SLUG: 'valex-tracker',
    };

    it('starts fine, disabled, with none of the GitHub vars set', () => {
      const env = loadEnv({ ...BASE });
      expect(env.github.enabled).toBe(false);
      expect(env.github.appId).toBeNull();
      expect(env.github.privateKey).toBeNull();
    });

    it('is enabled only once every GitHub var is present', () => {
      const partial = loadEnv({ ...BASE, GITHUB_APP_ID: GITHUB_VARS.GITHUB_APP_ID });
      expect(partial.github.enabled).toBe(false);

      const complete = loadEnv({ ...BASE, ...GITHUB_VARS });
      expect(complete.github.enabled).toBe(true);
    });

    it('unescapes literal "\\n" in the private key into real newlines', () => {
      const env = loadEnv({ ...BASE, ...GITHUB_VARS });
      expect(env.github.privateKey).toBe('-----BEGIN RSA PRIVATE KEY-----\nabc\ndef\n-----END RSA PRIVATE KEY-----\n');
    });

    it('defaults the API and OAuth base URLs to the real GitHub, overridable for tests', () => {
      const env = loadEnv({ ...BASE });
      expect(env.github.apiBaseUrl).toBe('https://api.github.com');
      expect(env.github.oauthBaseUrl).toBe('https://github.com');

      const overridden = loadEnv({
        ...BASE,
        GITHUB_API_BASE_URL: 'http://127.0.0.1:1234',
        GITHUB_OAUTH_BASE_URL: 'http://127.0.0.1:5678',
      });
      expect(overridden.github.apiBaseUrl).toBe('http://127.0.0.1:1234');
      expect(overridden.github.oauthBaseUrl).toBe('http://127.0.0.1:5678');
    });
  });
});
