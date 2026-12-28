import { generateKeyPairSync } from 'crypto';
import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { signAppJwt } from './jwt';

// A throwaway keypair generated fresh for this test file - never a real
// App's key, and never written anywhere outside this process's memory.
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
});

describe('signAppJwt', () => {
  it('produces a token the matching public key can verify, RS256', () => {
    const token = signAppJwt('Iv1.test-client-id', privateKey);
    const decoded = jwt.verify(token, publicKey, { algorithms: ['RS256'] }) as jwt.JwtPayload;
    expect(decoded.iss).toBe('Iv1.test-client-id');
  });

  it('backdates iat by 60s and expires within 10 minutes, per GitHub guidance', () => {
    const before = Math.floor(Date.now() / 1000);
    const token = signAppJwt('Iv1.test-client-id', privateKey);
    const decoded = jwt.verify(token, publicKey, { algorithms: ['RS256'] }) as jwt.JwtPayload;
    expect(decoded.iat).toBeLessThanOrEqual(before - 59);
    expect(decoded.exp! - decoded.iat!).toBeLessThanOrEqual(10 * 60);
  });

  it('fails verification against the wrong public key', () => {
    const { publicKey: otherPublicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    });
    const token = signAppJwt('Iv1.test-client-id', privateKey);
    expect(() => jwt.verify(token, otherPublicKey, { algorithms: ['RS256'] })).toThrow();
  });
});
