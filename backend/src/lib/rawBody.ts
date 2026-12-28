import type { Request } from 'express';

/** The exact bytes express.json() parsed `req.body` from - see app.ts's `verify` callback. */
export interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}
