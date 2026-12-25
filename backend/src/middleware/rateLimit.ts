import rateLimit from 'express-rate-limit';

/** Login/signup: slow down credential-guessing without locking out a normal typo-prone user. */
export const authAttemptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again later.' },
});

/** Invites: a stricter cap - an inviter has no reason to send dozens of invites a minute. */
export const inviteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many invites sent. Try again later.' },
});
