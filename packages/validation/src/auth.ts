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

export const refreshSchema = z
  .object({
    refreshToken: z.string().min(20).optional(),
  })
  .optional()
  .default({});

// ── MFA (TOTP) ─────────────────────────────────────────────────────────────

/** 6-8 digit TOTP code, or a backup code like ABCD-2345. */
const verificationCode = z
  .string()
  .trim()
  .min(6)
  .max(16)
  .regex(/^[0-9]{6,8}$|^[2-9A-HJ-KM-NP-Z]{4}-?[2-9A-HJ-KM-NP-Z]{4}$/i, {
    message: 'Enter the 6-digit code from your app, or a backup code.',
  });

export const mfaVerifySchema = z.object({
  mfaToken: z.string().min(20),
  code: verificationCode,
});
export type MfaVerifyInput = z.infer<typeof mfaVerifySchema>;

export const mfaActivateSchema = z.object({
  code: verificationCode,
});
export type MfaActivateInput = z.infer<typeof mfaActivateSchema>;

export const mfaDisableSchema = z.object({
  password: passwordField,
  code: verificationCode,
});
export type MfaDisableInput = z.infer<typeof mfaDisableSchema>;

export const mfaRegenerateBackupCodesSchema = z.object({
  password: passwordField,
});

