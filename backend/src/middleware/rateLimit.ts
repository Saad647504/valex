import { rateLimit } from 'express-rate-limit';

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

export const registerLimiter = rateLimit({
  ...commonOptions,
  limit: 10,
  message: { error: 'Too many attempts. Try again later.' },
});

/** Invites: a stricter cap - an inviter has no reason to send dozens of invites a minute. */
export const inviteLimiter = rateLimit({
  ...commonOptions,
  limit: 20,
  message: { error: 'Too many invites sent. Try again later.' },
});
