import { Router } from 'express';
import { z } from 'zod';
import type { AppEnv } from '@/config/env';
import { DUMMY_PASSWORD_HASH, hashPassword, signToken, verifyPassword } from '@/lib/auth';
import { asyncRoute, ConflictError, UnauthorizedError } from '@/lib/errors';
import { prisma } from '@/lib/prisma';
import { strictObject } from '@/lib/validation';
import { asAuthed, requireAuth } from '@/middleware/auth';
import { loginEmailLimiter, loginLimiter, registerLimiter } from '@/middleware/rateLimit';
import { validateBody } from '@/middleware/validate';

const registerSchema = strictObject({
  email: z.string().trim().toLowerCase().email().max(255),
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
  const router = Router();

  router.post(
    '/register',
    registerLimiter,
    validateBody(registerSchema),
    asyncRoute(async (req, res) => {
      const { email, password } = req.body as z.infer<typeof registerSchema>;
      const username = (req.body as z.infer<typeof registerSchema>).username ?? email.split('@')[0];
      const firstName = (req.body as z.infer<typeof registerSchema>).firstName ?? 'New';
      const lastName = (req.body as z.infer<typeof registerSchema>).lastName ?? 'User';

      const existing = await prisma.user.findFirst({ where: { OR: [{ email }, { username }] } });
      if (existing) {
        throw new ConflictError(
          existing.email === email ? 'An account with that email already exists.' : 'That username is already taken.'
        );
      }

      const user = await prisma.user.create({
        data: { email, username, firstName, lastName, password: await hashPassword(password) },
        select: PUBLIC_USER_SELECT,
      });

      const token = signToken({ userId: user.id }, env);
      res.status(201).json({ message: 'Registration successful', user, token });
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
