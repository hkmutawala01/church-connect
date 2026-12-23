import { z } from 'zod';

/** Shared field schemas and parameter shapes. */

export const uuidSchema = z.string().uuid('Must be a valid identifier');

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Must be a valid email address');

export const passwordField = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(/[a-zA-Z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a number');

export const phoneField = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{9,15}$/, 'Must be a valid phone number (e.g. +2547XXXXXXXX)');

export const slugField = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Lowercase letters, numbers and dashes only');

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type Pagination = z.infer<typeof paginationSchema>;

export const searchSchema = paginationSchema.extend({
  q: z.string().trim().max(120).optional(),
});

/** Helper: build a `LIMIT`/`OFFSET` pair from pagination input. */
export function pageBounds({ page, pageSize }: Pagination): { limit: number; offset: number } {
  return { limit: pageSize, offset: (page - 1) * pageSize };
}
