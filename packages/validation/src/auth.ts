import { z } from 'zod';
import { emailField, passwordField, uuidSchema } from './common';

export const registerSchema = z.object({
  email: emailField,
  password: passwordField,
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(20).optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const selectTenantSchema = z.object({
  tenantId: uuidSchema,
});
export type SelectTenantInput = z.infer<typeof selectTenantSchema>;

export const refreshSchema = z.object({
  refreshToken: z.string().min(20).optional(),
});
