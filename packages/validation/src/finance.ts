import { z } from 'zod';
import { uuidSchema, paginationSchema } from './common';

/** Money arrives as a strict decimal string; converted to minor units. */
const amountField = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Amount must be a decimal like 1500.00 (max 2 decimals)');

export const fundCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  accountId: uuidSchema.optional(),
  isRestricted: z.boolean().default(false),
});
export const fundUpdateSchema = fundCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const donationReverseSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export const donationCreateSchema = z.object({
  memberId: uuidSchema.optional(),
  fundId: uuidSchema,
  amount: amountField,
  channel: z.enum(['cash', 'mobile_money', 'bank', 'other']).default('cash'),
  donationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const donationListSchema = paginationSchema.extend({
  fundId: uuidSchema.optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const pledgeCreateSchema = z.object({
  memberId: uuidSchema,
  fundId: uuidSchema,
  amount: amountField,
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(500).optional(),
});
export const pledgeUpdateSchema = z.object({
  amount: amountField.optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes: z.string().trim().max(500).optional(),
  status: z.enum(['open', 'fulfilled', 'cancelled']).optional(),
});

export const accountCreateSchema = z.object({
  code: z.string().trim().regex(/^[0-9A-Za-z-]{1,20}$/),
  name: z.string().trim().min(1).max(120),
  type: z.enum(['asset', 'liability', 'equity', 'income', 'expense']),
  description: z.string().trim().max(500).optional(),
});
export const accountUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
});

export const journalLineSchema = z.object({
  accountId: uuidSchema,
  debit: amountField.default('0'),
  credit: amountField.default('0'),
  memo: z.string().trim().max(200).optional(),
});

export const journalCreateSchema = z.object({
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(1).max(300),
  reference: z.string().trim().max(60).optional(),
  lines: z.array(journalLineSchema).min(2).max(50),
});

export const expenseCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  amount: amountField,
  category: z.string().trim().max(60).default('general'),
  notes: z.string().trim().max(1000).optional(),
});
export const expenseUpdateSchema = expenseCreateSchema.partial();

export const bankAccountCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  bankName: z.string().trim().max(120).optional(),
  accountMask: z.string().trim().max(30).optional(),
});

export const bankTransactionCreateSchema = z.object({
  bankAccountId: uuidSchema,
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  direction: z.enum(['in', 'out']),
  amount: amountField,
  reference: z.string().trim().max(60).optional(),
});
export const bankTransactionUpdateSchema = z.object({
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  direction: z.enum(['in', 'out']).optional(),
  amount: amountField.optional(),
  reference: z.string().trim().max(60).optional(),
});
