import { execFileSync } from 'child_process';
import { describe, expect, it } from 'vitest';
import { COMPROMISED_JWT_SECRET_SHA256_HASHES, loadEnv, sha256, EnvValidationError } from '@/config/env';

const LEAK_COMMIT = 'f865fc3';
const LEAK_PATH = 'backend/src/ultra-minimal.js';

/**
 * Pulls the real JWT_SECRET value that commit f865fc3 hardcoded into
 * ultra-minimal.js straight out of git history, hashes it, and returns
 * only the hash - the plaintext never leaves this function (not
 * returned, not logged, not written anywhere), so this test proves the
 * blocklist against the actual leaked value without putting it in the
 * repo a second time.
 */
function hashOfLeakedSecret(): string {
  const fileAtCommit = execFileSync('git', ['show', `${LEAK_COMMIT}:${LEAK_PATH}`], { encoding: 'utf8' });
  const match = /process\.env\.JWT_SECRET\s*=\s*['"]([^'"]+)['"]/.exec(fileAtCommit);
  if (!match) throw new Error('Could not locate the JWT_SECRET assignment in that commit - has the file moved?');
  return sha256(match[1]);
}

const BASE = {
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/valex',
};

describe('the real leaked JWT secret', () => {
  it("is in the default blocklist (the hash committed for this must actually match commit f865fc3's value)", () => {
    expect(COMPROMISED_JWT_SECRET_SHA256_HASHES).toContain(hashOfLeakedSecret());
  });

  it('is refused as JWT_SECRET by loadEnv using only the default blocklist', () => {
    const leakedSecretForThisProcessOnly = execFileSync('git', ['show', `${LEAK_COMMIT}:${LEAK_PATH}`], { encoding: 'utf8' }).match(
      /process\.env\.JWT_SECRET\s*=\s*['"]([^'"]+)['"]/
    )?.[1];
    if (!leakedSecretForThisProcessOnly) throw new Error('setup failed');
    expect(() => loadEnv({ ...BASE, JWT_SECRET: leakedSecretForThisProcessOnly })).toThrow(EnvValidationError);
  });
});
