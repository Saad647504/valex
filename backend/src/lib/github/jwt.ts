import jwt from 'jsonwebtoken';

/**
 * The short-lived JWT a GitHub App signs with its own private key to
 * authenticate as itself (never as an installation or a user) - the
 * only way to mint an installation access token (client.ts). GitHub's
 * own guidance: iat 60s in the past for clock drift, exp no more than
 * 10 minutes out, iss the App's client id.
 */
export function signAppJwt(appClientId: string, privateKeyPem: string): string {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    { iat: now - 60, exp: now + 9 * 60, iss: appClientId },
    privateKeyPem,
    { algorithm: 'RS256' }
  );
}
