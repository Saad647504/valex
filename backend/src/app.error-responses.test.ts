import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '@/app';
import { loadEnv } from '@/config/env';

const env = loadEnv();
const app = createApp(env);

describe('error responses that must never be a bare 500', () => {
  it('malformed JSON in the request body answers 400, not 500', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{this is not valid json');
    expect(res.status).toBe(400);
  });

  it('a request body over the size limit answers 413, not 500', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send({ email: 'whoever@example.com', password: 'x'.repeat(2 * 1024 * 1024) });
    expect(res.status).toBe(413);
  });
});
