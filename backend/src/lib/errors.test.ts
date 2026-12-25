import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { AppError, errorHandler, NotFoundError } from './errors';

function mockRes() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    headersSent: false,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: unknown };
}

describe('errorHandler', () => {
  it('answers an AppError with its own status and message', () => {
    const res = mockRes();
    errorHandler(new NotFoundError('Project not found.'), {} as Request, res, vi.fn());
    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Project not found.' });
  });

  it('never forwards an unexpected error\'s message or stack to the client', () => {
    // The old server did `res.status(500).json({ error: '...', details: error?.message })`
    // on its catch blocks - this is exactly what that pattern must never do again.
    const secretLookingMessage = 'connect ECONNREFUSED 10.0.0.5:5432 password=hunter2';
    const res = mockRes();
    const logSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    errorHandler(new Error(secretLookingMessage), { method: 'GET', path: '/api/whatever' } as Request, res, vi.fn());

    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain(secretLookingMessage);
    expect(res.body).toEqual({ error: 'Something went wrong.' });
    logSpy.mockRestore();
  });

  it('is an AppError-aware class hierarchy, not a generic status/message pair', () => {
    const err = new AppError(418, "I'm a teapot");
    expect(err).toBeInstanceOf(Error);
    expect(err.statusCode).toBe(418);
  });
});
