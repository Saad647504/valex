import { PrismaClient } from '@prisma/client';

/**
 * The one Prisma client for the whole process. Reused across requests and
 * modules instead of each one creating its own (which would each open their
 * own connection pool).
 */
export const prisma = new PrismaClient();
