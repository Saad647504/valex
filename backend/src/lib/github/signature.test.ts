import { createHmac } from 'crypto';
import { describe, expect, it } from 'vitest';
import { verifyWebhookSignature } from './signature';

const SECRET = 'a-webhook-secret';

function sign(body: Buffer, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

describe('verifyWebhookSignature', () => {
  it("accepts GitHub's own documented secret/payload pair", () => {
    const body = Buffer.from('Hello, World!', 'utf8');
    expect(verifyWebhookSignature(body, sign(body, "It's a Secret to Everybody"), "It's a Secret to Everybody")).toBe(true);
  });

  it('accepts a correctly signed body', () => {
    const body = Buffer.from(JSON.stringify({ hello: 'world' }), 'utf8');
    expect(verifyWebhookSignature(body, sign(body, SECRET), SECRET)).toBe(true);
  });

  it('rejects a body that was tampered with after signing', () => {
    const body = Buffer.from(JSON.stringify({ hello: 'world' }), 'utf8');
    const signature = sign(body, SECRET);
    const tampered = Buffer.from(JSON.stringify({ hello: 'tampered' }), 'utf8');
    expect(verifyWebhookSignature(tampered, signature, SECRET)).toBe(false);
  });

  it('rejects a signature made with the wrong secret', () => {
    const body = Buffer.from('{}', 'utf8');
    expect(verifyWebhookSignature(body, sign(body, 'wrong-secret'), SECRET)).toBe(false);
  });

  it('rejects a missing signature header', () => {
    expect(verifyWebhookSignature(Buffer.from('{}'), undefined, SECRET)).toBe(false);
  });

  it('rejects a malformed/short signature header without throwing', () => {
    expect(verifyWebhookSignature(Buffer.from('{}'), 'sha256=not-even-hex', SECRET)).toBe(false);
    expect(verifyWebhookSignature(Buffer.from('{}'), 'garbage', SECRET)).toBe(false);
    expect(verifyWebhookSignature(Buffer.from('{}'), '', SECRET)).toBe(false);
  });

  it('rejects the legacy sha1 header shape even if otherwise well-formed', () => {
    const body = Buffer.from('{}', 'utf8');
    const sha1ish = `sha1=${createHmac('sha1', SECRET).update(body).digest('hex')}`;
    expect(verifyWebhookSignature(body, sha1ish, SECRET)).toBe(false);
  });
});
