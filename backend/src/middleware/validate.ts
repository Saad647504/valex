import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import { BadRequestError } from '@/lib/errors';

/**
 * Parses req.body against `schema` and replaces it with the parsed result.
 * Route schemas must be built with strictObject() (see lib/validation.ts),
 * not z.object() directly - Zod strips unknown keys by default instead of
 * rejecting them, which would let a caller smuggle extra fields past
 * whatever a route handler explicitly reads.
 */
export function validateBody(schema: ZodType): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(new BadRequestError(result.error.issues.map((issue) => issue.message).join(' ')));
      return;
    }
    req.body = result.data;
    next();
  };
}

export function validateQuery(schema: ZodType): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(new BadRequestError(result.error.issues.map((issue) => issue.message).join(' ')));
      return;
    }
    (req as Request & { validatedQuery: unknown }).validatedQuery = result.data;
    next();
  };
}
