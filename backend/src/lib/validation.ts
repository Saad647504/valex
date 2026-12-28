import { z } from 'zod';

/**
 * Every route body/query schema should be built from this, not z.object()
 * directly: z.object() silently strips unknown keys, while .strict()
 * rejects them outright - the behavior every route wants here.
 */
export function strictObject<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.object(shape).strict();
}

export const cuid = () => z.string().min(1).max(40);

// Accepts any string `new Date()` can actually parse - rejects things
// like "not-a-date" up front instead of letting them become an
// Invalid Date that only blows up later, wherever it's eventually used.
export const isoDateString = () => z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Must be a valid date.');

// Generous but finite - no column accepts an unbounded string.
export const shortText = (max: number) => z.string().trim().min(1).max(max);
export const optionalText = (max: number) => z.string().trim().max(max).optional();

// @system.internal is reserved for the one "Deleted User" placeholder
// account (lib/accountDeletion.ts) that other people's content gets
// reattributed to when they delete their own account - a real sign-up
// under that domain would either collide with it outright, or (if ever
// looked up again by email instead of its fixed id) let that real
// account quietly become the author of deleted people's comments and
// activity.
export function isReservedSystemEmail(email: string): boolean {
  return email.toLowerCase().endsWith('@system.internal');
}
