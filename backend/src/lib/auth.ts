import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { AppEnv } from '@/config/env';

const BCRYPT_ROUNDS = 10;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Not a real credential - a fixed hash to compare against when no user
 * was found, so login takes the same time whether or not the email has
 * an account. Computed once at module load (bcrypt.hashSync is the slow
 * part); comparing against it still costs a real bcrypt.compare.
 */
export const DUMMY_PASSWORD_HASH = bcrypt.hashSync('no-such-account-timing-safety-placeholder', BCRYPT_ROUNDS);

export interface JwtPayload {
  userId: string;
  iat?: number;
  exp?: number;
}

export function signToken(payload: JwtPayload, env: Pick<AppEnv, 'jwtSecret' | 'jwtExpiresIn'>): string {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: env.jwtExpiresIn } as jwt.SignOptions);
}

export function verifyToken(token: string, env: Pick<AppEnv, 'jwtSecret'>): JwtPayload {
  return jwt.verify(token, env.jwtSecret) as JwtPayload;
}
