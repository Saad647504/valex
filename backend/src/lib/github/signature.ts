import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Verifies a webhook delivery's X-Hub-Signature-256 header against the
 * exact raw request body (BUILD.md Phase 4 point 3/7: "check the
 * signature on the raw body, before reading anything"). Must be called
 * with the untouched bytes express.json() parsed from - a re-serialized
 * body never reproduces the same signature, since JSON.stringify can
 * reorder keys or change whitespace GitHub's own serialization used.
 *
 * Comparison is constant-time (crypto.timingSafeEqual), per GitHub's own
 * guidance against `===` here - a byte-by-byte early exit would let a
 * remote attacker learn the correct signature one byte at a time via
 * response timing.
 */
export function verifyWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined, secret: string): boolean {
  if (!signatureHeader) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signatureHeader, 'utf8');
  // timingSafeEqual throws on a length mismatch rather than returning
  // false - a forged or truncated header is the normal case this has to
  // handle, not an exceptional one.
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}
