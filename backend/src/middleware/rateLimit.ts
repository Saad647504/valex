import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { AuthedRequest } from '@/middleware/auth';

const commonOptions = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: true,
  legacyHeaders: false,
} as const;

/** Credential-guessing protection. Login and signup get separate counters, so hammering one doesn't lock out the other. */
export const loginLimiter = rateLimit({
  ...commonOptions,
  limit: 10,
  message: { error: 'Too many attempts. Try again later.' },
});

/**
 * The IP-based limiter above only stops one address from being hammered
 * - it does nothing against a distributed attack that spreads guesses
 * for one account across many addresses (or, before req.ip was fixed to
 * use the real client IP, against every visitor sharing Render's proxy
 * address). This counts failed logins against the target email itself,
 * regardless of claimed IP. skipSuccessfulRequests means a correct
 * password never counts against the account's own limit.
 */
export const loginEmailLimiter = rateLimit({
  ...commonOptions,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req: Request) => {
    const email = (req.body as { email?: unknown } | undefined)?.email;
    return typeof email === 'string' ? email : 'unknown';
  },
  message: { error: 'Too many attempts for this account. Try again later.' },
});

export const registerLimiter = rateLimit({
  ...commonOptions,
  limit: 10,
  message: { error: 'Too many attempts. Try again later.' },
});

/** A stolen/guessed session shouldn't get unlimited current-password guesses - keyed per account, not per IP, since the attacker's IP is irrelevant once they already have a valid token. */
export const passwordChangeLimiter = rateLimit({
  ...commonOptions,
  limit: 10,
  keyGenerator: (req: Request) => (req as AuthedRequest).user?.id ?? ipKeyGenerator(req.ip ?? 'unknown'),
  message: { error: 'Too many attempts. Try again later.' },
});

/** Invites: a stricter cap - an inviter has no reason to send dozens of invites a minute. */
export const inviteLimiter = rateLimit({
  ...commonOptions,
  limit: 20,
  message: { error: 'Too many invites sent. Try again later.' },
});

const DAY_MS = 24 * 60 * 60 * 1000;

/** The demo AI route needs no account, so it's limited by address instead - 10 a day per visitor. */
export const demoAiIpLimiter = rateLimit({
  windowMs: DAY_MS,
  standardHeaders: true,
  legacyHeaders: false,
  limit: 10,
  message: { error: 'AI_UNAVAILABLE', message: "The AI can't answer right now. Try again." },
});

/** On top of the per-visitor cap: 300 demo AI requests a day for everyone together, so no single day's OpenAI bill is open-ended. */
export const demoAiGlobalLimiter = rateLimit({
  windowMs: DAY_MS,
  standardHeaders: true,
  legacyHeaders: false,
  limit: 300,
  keyGenerator: () => 'global',
  message: { error: 'AI_UNAVAILABLE', message: "The AI can't answer right now. Try again." },
});
