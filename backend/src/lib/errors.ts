import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

/**
 * Thrown deliberately by routes/services for a specific, expected failure.
 * `message` is shown to the client as-is, so it must never carry internal
 * detail - only AppError's message reaches the response body; anything else
 * thrown is logged on the server and answered with a generic message.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code?: string;

  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.name = new.target.name;
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad request.') {
    super(400, message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'You need to log in.') {
    super(401, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You don't have access to that.") {
    super(403, message);
  }
}

/**
 * A wrong *current* password on an already-authenticated request (changing
 * the password itself, deleting the account, changing the email) - never
 * 401, which apiRequest's own client-side handling treats as "the session
 * itself ended" and signs the person out. The distinct code lets the
 * client tell this apart from any other 403 without matching on wording.
 */
export class WrongPasswordError extends AppError {
  constructor(message = 'Current password is incorrect.') {
    super(403, message, 'WRONG_PASSWORD');
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found.') {
    super(404, message);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'That already exists.') {
    super(409, message);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = 'Too many attempts. Try again later.') {
    super(429, message);
  }
}

/**
 * Registered after every route (order matters - Express only reaches an
 * error handler defined after the routes it covers). Never forwards
 * `err.message` or a stack trace for anything but an AppError we threw on
 * purpose: an unexpected error is logged here and answered generically.
 */
export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json(err.code ? { error: err.code, message: err.message } : { error: err.message });
    return;
  }

  // A route schema that calls .parse() directly (instead of going
  // through validateBody/validateQuery) throws a raw ZodError rather
  // than a BadRequestError - still the caller's fault, not ours.
  if (err instanceof ZodError) {
    res.status(400).json({ error: err.issues.map((issue) => issue.message).join(' ') });
    return;
  }

  // body-parser's own errors for a malformed or oversized request body
  // already carry the right status - express.json() throws before any
  // route runs, so these never reach validateBody either.
  if (err instanceof Object && 'type' in err) {
    if (err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'The request body is not valid JSON.' });
      return;
    }
    if (err.type === 'entity.too.large') {
      res.status(413).json({ error: 'The request body is too large.' });
      return;
    }
  }

  console.error(`Unhandled error on ${req.method} ${req.path}:`, err);
  res.status(500).json({ error: 'Something went wrong.' });
}

/** Wraps an async route handler so a rejected promise reaches errorHandler instead of hanging. */
export function asyncRoute<Req extends Request = Request>(
  handler: (req: Req, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Req, res: Response, next: NextFunction): void => {
    handler(req, res, next).catch(next);
  };
}
