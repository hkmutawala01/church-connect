import { z } from 'zod';
import { uuidSchema, phoneField, paginationSchema } from './common';
import { MEMBER_STATUSES } from '@church-connect/types';

export const memberCreateSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  gender: z.enum(['male', 'female']).optional(),
  phone: phoneField.optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  address: z.string().trim().max(240).optional(),
  branchId: uuidSchema.optional(),
  status: z.enum(MEMBER_STATUSES as unknown as [string, ...string[]]).default('member'),
  joinedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(2000).optional(),
});
export type MemberCreateInput = z.infer<typeof memberCreateSchema>;

export const memberUpdateSchema = memberCreateSchema.partial();
export type MemberUpdateInput = z.infer<typeof memberUpdateSchema>;

export const memberListSchema = paginationSchema.extend({
  q: z.string().trim().max(120).optional(),
  status: z.string().trim().max(40).optional(),
  branchId: uuidSchema.optional(),
});

export const familyCreateSchema = z.object({
  familyName: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(1000).optional(),
});
export const familyUpdateSchema = familyCreateSchema.partial();
export const familyAddMemberSchema = z.object({
  memberId: uuidSchema,
  relationship: z.enum(['head', 'spouse', 'child', 'other']).default('other'),
  isPrimary: z.boolean().default(false),
});

export const visitorCreateSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  gender: z.enum(['male', 'female']).optional(),
  phone: phoneField.optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  serviceId: uuidSchema.optional(),
  source: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(1000).optional(),
});
export const visitorUpdateSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  gender: z.enum(['male', 'female']).optional(),
  phone: phoneField.optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const followupCreateSchema = z.object({
  visitorMemberId: uuidSchema,
  assignedToMemberId: uuidSchema.optional(),
  dueAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const sessionCreateSchema = z.object({
  serviceId: uuidSchema,
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const attendanceSubmitSchema = z.object({
  memberIds: z.array(uuidSchema).max(500).default([]),
  headcounts: z
    .array(z.object({ category: z.string().trim().min(1).max(40), count: z.number().int().min(0).max(10000) }))
    .default([]),
});

export const ministryCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().max(60).optional(),
  branchId: uuidSchema.optional(),
  leaderMemberId: uuidSchema.optional(),
});
export const ministryUpdateSchema = ministryCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const groupCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  meetingDay: z.number().int().min(0).max(6).optional(),
  meetingTime: z.string().trim().max(10).optional(),
  location: z.string().trim().max(160).optional(),
  leaderMemberId: uuidSchema.optional(),
});
export const groupUpdateSchema = groupCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const eventCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000).optional(),
  category: z.string().trim().max(60).default('general'),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().optional(),
  location: z.string().trim().max(160).optional(),
  branchId: uuidSchema.optional(),
  isPublic: z.boolean().default(true),
  capacity: z.number().int().min(1).max(100000).optional(),
});

export const eventUpdateSchema = eventCreateSchema.partial().extend({
  status: z.enum(['draft', 'published', 'cancelled', 'completed']).optional(),
});

export const volunteerCreateSchema = z.object({
  memberId: uuidSchema,
  ministryId: uuidSchema.optional(),
  skills: z.array(z.string().trim().max(40)).max(10).optional(),
  notes: z.string().trim().max(500).optional(),
});
export const volunteerUpdateSchema = z.object({
  ministryId: uuidSchema.nullable().optional(),
  skills: z.array(z.string().trim().max(40)).max(10).optional(),
  notes: z.string().trim().max(500).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export const memberRefSchema = z.object({
  memberId: uuidSchema,
  role: z.enum(["member", "leader", "assistant"]).optional(),
});
