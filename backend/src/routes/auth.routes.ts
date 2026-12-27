import { Router } from 'express';
import { createTrackedRouter } from '@/lib/routeRegistry';
import { z } from 'zod';
import type { AppEnv } from '@/config/env';
import { DUMMY_PASSWORD_HASH, hashPassword, signToken, verifyPassword } from '@/lib/auth';
import { asyncRoute, ConflictError, UnauthorizedError } from '@/lib/errors';
import { prisma } from '@/lib/prisma';
import { isReservedSystemEmail, strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { loginEmailLimiter, loginLimiter, registerLimiter } from '@/middleware/rateLimit';
import { validateBody } from '@/middleware/validate';

const registerSchema = strictObject({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email()
    .max(255)
    .refine((email) => !isReservedSystemEmail(email), '@system.internal is reserved and cannot be used to register.'),
  username: z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[a-z0-9_]+$/i, 'Username can only contain letters, numbers and underscores.')
    .optional(),
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().min(1).max(60).optional(),
  password: z.string().min(8).max(200),
});

const loginSchema = strictObject({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(1).max(200),
});

const PUBLIC_USER_SELECT = {
  id: true,
  email: true,
  username: true,
  firstName: true,
  lastName: true,
  role: true,
  avatar: true,
} as const;

export function authRoutes(env: AppEnv): Router {
  const router = createTrackedRouter('/api/auth');

  router.post(
    '/register',
    registerLimiter(env),
    validateBody(registerSchema),
    asyncRoute(async (req, res) => {
      const { email, password } = req.body as z.infer<typeof registerSchema>;
      const suppliedUsername = (req.body as z.infer<typeof registerSchema>).username;
      const firstName = (req.body as z.infer<typeof registerSchema>).firstName ?? 'New';
      const lastName = (req.body as z.infer<typeof registerSchema>).lastName ?? 'User';

      const existing = await prisma.user.findFirst({
        where: suppliedUsername ? { OR: [{ email }, { username: suppliedUsername }] } : { email },
      });
      if (existing) {
        throw new ConflictError(
          existing.email === email ? 'An account with that email already exists.' : 'That username is already taken.'
        );
      }

      const hashedPassword = await hashPassword(password);
      // Two different email domains can share a local-part (john@gmail.com,
      // john@outlook.com) - an auto-generated username colliding with
      // someone else's is not this person's fault, so it gets a numeric
      // suffix instead of failing their signup outright. A username they
      // typed themselves is their choice, so that still just conflicts.
      const baseUsername = (suppliedUsername ?? email.split('@')[0]).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 28) || 'user';

      for (let attempt = 0; ; attempt++) {
        const username = suppliedUsername ?? (attempt === 0 ? baseUsername : `${baseUsername}${attempt + 1}`.slice(0, 32));
        try {
          const user = await prisma.user.create({
            data: { email, username, firstName, lastName, password: hashedPassword },
            select: PUBLIC_USER_SELECT,
          });

          // An invite sent to this email before it had an account couldn't
          // be linked by inviteeId at the time - link it now, so it shows
          // up in this person's pending invitations the moment they exist.
          await prisma.projectInvitation.updateMany({
            where: { email, inviteeId: null, status: 'PENDING' },
            data: { inviteeId: user.id },
          });

          const token = signToken({ userId: user.id }, env);
          res.status(201).json({ message: 'Registration successful', user, token });
          return;
        } catch (err) {
          const isUniqueViolation = err instanceof Object && 'code' in err && err.code === 'P2002';
          if (!isUniqueViolation) throw err;

          const target = (err as { meta?: { target?: string[] } }).meta?.target ?? [];
          const violatedEmail = target.some((field) => field.toLowerCase().includes('email'));
          const canRetryWithNewUsername = !violatedEmail && !suppliedUsername && attempt < 20;
          if (!canRetryWithNewUsername) {
            throw new ConflictError(violatedEmail ? 'An account with that email already exists.' : 'That username is already taken.');
          }
          // Someone else just took this exact username in the moment
          // between our check and this create - try the next suffix.
        }
      }
    })
  );

  router.post(
    '/login',
    loginLimiter,
    validateBody(loginSchema),
    loginEmailLimiter,
    asyncRoute(async (req, res) => {
      const { email, password } = req.body as z.infer<typeof loginSchema>;

      const user = await prisma.user.findUnique({ where: { email } });
      // Same response whether the email doesn't exist or the password is
      // wrong - telling them apart would confirm which emails have accounts.
      // Comparing against a dummy hash when there's no user keeps the two
      // cases taking the same time too - a bare `!user ||` short-circuit
      // would skip bcrypt entirely and answer measurably faster.
      const passwordMatches = await verifyPassword(password, user?.password ?? DUMMY_PASSWORD_HASH);
      if (!user || !user.isActive || !passwordMatches) {
        throw new UnauthorizedError('Invalid email or password.');
      }

      const token = signToken({ userId: user.id }, env);
      res.json({
        message: 'Login successful',
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
          avatar: user.avatar,
        },
        token,
      });
    })
  );

  router.get(
    '/me',
    requireAuth(env),
    asyncRoute(async (req, res) => {
      const user = await prisma.user.findUnique({
        where: { id: asAuthed(req).user.id },
        select: { ...PUBLIC_USER_SELECT, isActive: true, isDemo: true, createdAt: true },
      });
      if (!user) throw new UnauthorizedError();
      res.json(user);
    })
  );

  return router;
}
