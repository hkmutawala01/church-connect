import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { uuidSchema } from '@church-connect/validation';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { AuditService } from '../../common/audit.service';
import { CareService } from './care.service';
import { ChildrenService } from './children.service';

const prayerCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(4000),
  visibility: z.enum(['public', 'members', 'pastoral_team']).default('members'),
  isAnonymous: z.boolean().default(false),
  submittedByMemberId: uuidSchema.optional(),
});

const prayerPatchSchema = z.object({
  status: z.enum(['open', 'answered', 'closed']).optional(),
  assignedToMemberId: uuidSchema.nullable().optional(),
  prayedFor: z.boolean().optional(),
});

const caseCreateSchema = z.object({
  memberMemberId: uuidSchema,
  assignedPastorMemberId: uuidSchema.optional(),
  title: z.string().trim().min(1).max(200),
  category: z.enum(['counselling', 'illness', 'bereavement', 'discipleship', 'restoration', 'other']).default('other'),
  summary: z.string().trim().max(300).optional(),
});

const caseNoteSchema = z.object({
  content: z.string().trim().min(1).max(8000),
  authorMemberId: uuidSchema.optional(),
});

// Audit round 3, M4: every request body is schema-validated — these
// previously-raw update routes could carry arbitrary keys/sizes.
const caseUpdateSchema = z.object({
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(),
  assignedPastorMemberId: uuidSchema.optional(),
});

const visitCompleteSchema = z.object({
  notes: z.string().trim().max(4000).optional(),
});

const welfareAssessmentSchema = z.object({
  needsLevel: z.enum(['low', 'moderate', 'high', 'critical']),
  notes: z.string().trim().max(4000).optional(),
  assessorMemberId: uuidSchema.optional(),
});

const checkinSchema = z.object({
  childId: uuidSchema,
  classroomId: uuidSchema.optional(),
});

const visitSchema = z.object({
  caseId: uuidSchema.optional(),
  memberId: uuidSchema,
  visitType: z.enum(['home_visit', 'hospital', 'phone_call', 'office']).default('home_visit'),
  scheduledAt: z.string().datetime(),
  notes: z.string().trim().max(1000).optional(),
});

const welfareCaseSchema = z.object({
  memberId: uuidSchema,
  caseType: z.enum(['financial', 'food', 'medical', 'housing', 'education']),
  description: z.string().trim().max(2000).optional(),
  requestedAmount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).optional(),
});

const welfareDisburseSchema = z.object({
  amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
  method: z.enum(['cash', 'mobile_money', 'bank']).default('cash'),
  // H15: approvedByMemberId is resolved from the signed-in user, never sent.
  notes: z.string().trim().max(500).optional(),
});

const childCreateSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(1000).optional(),
  guardianMemberId: uuidSchema.optional(),
});

/**
 * Secure checkout: the collector must PRESENT the one-time pickup code that
 * was issued to the guardian at check-in. Name/phone/member knowledge is
 * not authorization — `collectedByName` is an informational audit label only.
 */
const childCheckoutSchema = z.object({
  pickupCode: z.string().regex(/^\d{6}$/, 'Pickup code must be the 6 digits given to the guardian at check-in.'),
  collectedByName: z.string().trim().min(2).max(120).optional(),
});

/** Emergency override — separate children:override permission, reason mandatory. */
const childCheckoutOverrideSchema = z.object({
  releasedTo: z.string().trim().min(2).max(120),
  reason: z.string().trim().min(10).max(500),
});

const pickupCreateSchema = z
  .object({
    pickupMemberId: uuidSchema.optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(9).max(20).optional(),
  })
  .refine((v) => v.pickupMemberId || v.fullName, {
    message: 'Provide pickupMemberId or fullName.',
  });

const incidentCreateSchema = z.object({
  childId: uuidSchema.optional(),
  severity: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  description: z.string().trim().min(1).max(8000),
  occurredAt: z.string().datetime().optional(),
  reportedByMemberId: uuidSchema.optional(),
});

@ApiTags('prayer')
@Controller('prayer')
export class PrayerController {
  constructor(
    private readonly careService: CareService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions('prayer:read')
  async list(@CurrentContext() ctx: TenantRequestContext, @Query('status') status?: string, @Query('visibility') visibility?: string) {
    return this.careService.listPrayers(ctx.tenantId!, ctx.userId, { status, visibility });
  }

  @Post()
  @RequirePermissions('prayer:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(prayerCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.careService.createPrayer(ctx.tenantId!, ctx.userId, body as never);
  }

  @Patch(':id')
  @RequirePermissions('prayer:write')
  async update(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(prayerPatchSchema)) body: Record<string, unknown>,
  ) {
    return this.careService.updatePrayer(ctx.tenantId!, ctx.userId, id, body as never);
  }
}

@ApiTags('pastoral')
@Controller('pastoral')
export class PastoralController {
  constructor(
    private readonly careService: CareService,
    private readonly audit: AuditService,
  ) {}

  @Get('cases')
  @RequirePermissions('pastoral:read')
  async cases(@CurrentContext() ctx: TenantRequestContext, @Query('status') status?: string) {
    return this.careService.listCases(ctx.tenantId!, ctx.userId, { status });
  }

  @Get('cases/:id')
  @RequirePermissions('pastoral:read')
  async caseDetail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.careService.caseDetail(ctx.tenantId!, ctx.userId, id);
  }

  @Post('cases')
  @RequirePermissions('pastoral:write')
  async createCase(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(caseCreateSchema)) body: Record<string, unknown>,
  ) {
    const created = await this.careService.createCase(ctx.tenantId!, ctx.userId, body as never);
    // H8 (audit round 5): care edits are audit-logged.
    await this.audit.record({
      action: 'care.case_created',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'pastoral_case',
      resourceId: created.id,
      metadata: { category: created.category, title: created.title, status: created.status },
    });
    return created;
  }

  @Patch('cases/:id')
  @RequirePermissions('pastoral:write')
  async updateCase(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(caseUpdateSchema)) body: { status?: string; assignedPastorMemberId?: string },
  ) {
    const updated = await this.careService.updateCase(ctx.tenantId!, ctx.userId, id, body);
    // H8 (audit round 5): care edits are audit-logged.
    await this.audit.record({
      action: 'care.case_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'pastoral_case',
      resourceId: id,
      metadata: { status: updated.status, assignedPastorMemberId: updated.assignedPastorMemberId ?? null },
    });
    return updated;
  }

  /** Confidential note — encrypted at rest, readable only via case detail. */
  @Post('cases/:id/notes')
  @RequirePermissions('pastoral:write')
  async addNote(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(caseNoteSchema)) body: { content: string; authorMemberId?: string },
  ) {
    return this.careService.addCaseNote(ctx.tenantId!, ctx.userId, id, body.content, body.authorMemberId);
  }

  @Get('visits')
  @RequirePermissions('pastoral:read')
  async visits(@CurrentContext() ctx: TenantRequestContext) {
    return this.careService.upcomingVisits(ctx.tenantId!, ctx.userId);
  }

  @Post('visits')
  @RequirePermissions('pastoral:write')
  async scheduleVisit(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(visitSchema)) body: Record<string, unknown>,
  ) {
    return this.careService.scheduleVisit(ctx.tenantId!, ctx.userId, body as never);
  }

  @Patch('visits/:id/complete')
  @RequirePermissions('pastoral:write')
  async completeVisit(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(visitCompleteSchema)) body: { notes?: string },
  ) {
    return this.careService.completeVisit(ctx.tenantId!, ctx.userId, id, body?.notes);
  }
}

@ApiTags('welfare')
@Controller('welfare')
export class WelfareController {
  constructor(private readonly careService: CareService, private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('welfare:read')
  async list(@CurrentContext() ctx: TenantRequestContext, @Query('status') status?: string) {
    return this.careService.listWelfare(ctx.tenantId!, ctx.userId, { status });
  }

  @Post()
  @RequirePermissions('welfare:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(welfareCaseSchema)) body: Record<string, unknown>,
  ) {
    return this.careService.createWelfareCase(ctx.tenantId!, ctx.userId, body as never);
  }

  @Post(':id/assessments')
  @RequirePermissions('welfare:write')
  async assess(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(welfareAssessmentSchema)) body: { needsLevel: string; notes?: string; assessorMemberId?: string },
  ) {
    return this.careService.assessWelfare(ctx.tenantId!, ctx.userId, id, body);
  }

  /** Requires the separate welfare:approve permission. */
  @Post(':id/disbursements')
  @RequirePermissions('welfare:approve')
  async disburse(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(welfareDisburseSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.careService.disburseWelfare(ctx.tenantId!, ctx.userId, id, body as never);
    await this.audit.record({
      action: 'welfare.disbursement_recorded',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'welfare_disbursement',
      resourceId: result.id,
      metadata: { caseId: id, amount: result.amount, method: result.method },
    });
    return result;
  }
}

@ApiTags('children')
@Controller('children')
export class ChildrenController {
  constructor(
    private readonly childrenService: ChildrenService,
    private readonly careService: CareService,
  ) {}

  @Get()
  @RequirePermissions('children:read')
  async list(@CurrentContext() ctx: TenantRequestContext) {
    return this.childrenService.listChildren(ctx.tenantId!, ctx.userId);
  }

  @Get('classrooms')
  @RequirePermissions('children:read')
  async classrooms(@CurrentContext() ctx: TenantRequestContext) {
    return this.childrenService.listClassrooms(ctx.tenantId!, ctx.userId);
  }

  @Get('checkins')
  @RequirePermissions('children:read')
  async todayCheckins(@CurrentContext() ctx: TenantRequestContext) {
    return this.childrenService.todayCheckins(ctx.tenantId!, ctx.userId);
  }

  @Get(':id')
  @RequirePermissions('children:read')
  async detail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.childrenService.childDetail(ctx.tenantId!, ctx.userId, id);
  }

  @Post()
  @RequirePermissions('children:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(childCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.childrenService.createChild(ctx.tenantId!, ctx.userId, body as never);
  }

  @Post('checkins')
  @RequirePermissions('children:write')
  async checkin(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(checkinSchema)) body: { childId: string; classroomId?: string },
  ) {
    return this.childrenService.checkin(ctx.tenantId!, ctx.userId, body);
  }

  /**
   * Secure checkout: possession of the one-time pickup CODE (issued to the
   * guardian at check-in) is the only authorization. A typed name or phone
   * number — even a perfectly matching one — is never proof.
   */
  @Patch('checkins/:id/checkout')
  @RequirePermissions('children:write')
  async checkout(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(childCheckoutSchema)) body: { pickupCode: string; collectedByName?: string },
  ) {
    return this.childrenService.checkout(ctx.tenantId!, ctx.userId, id, body);
  }

  /**
   * Emergency override — separate `children:override` permission. The staff
   * member identifies the collector and states a reason; both are recorded
   * in the immutable audit log.
   */
  @Post('checkins/:id/checkout/override')
  @RequirePermissions('children:override')
  async checkoutOverride(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(childCheckoutOverrideSchema)) body: { releasedTo: string; reason: string },
  ) {
    return this.childrenService.checkoutOverride(ctx.tenantId!, ctx.userId, id, body);
  }

  /** Authorized pickup registry for a child. */
  @Get(':id/pickups')
  @RequirePermissions('children:read')
  async listPickups(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.childrenService.listPickups(ctx.tenantId!, ctx.userId, id);
  }

  @Post(':id/pickups')
  @RequirePermissions('children:write')
  async addPickup(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(pickupCreateSchema)) body: { pickupMemberId?: string; fullName?: string; phone?: string },
  ) {
    return this.childrenService.addPickup(ctx.tenantId!, ctx.userId, id, body);
  }

  /** Mark an authorized pickup as identity-verified. */
  @Patch('pickups/:id/verify')
  @RequirePermissions('children:write')
  async verifyPickup(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.childrenService.verifyPickup(ctx.tenantId!, ctx.userId, id);
  }

  /** Safeguarding incidents — separate safeguarding permission. */
  @Get('safeguarding/incidents')
  @RequirePermissions('safeguarding:read')
  async incidents(@CurrentContext() ctx: TenantRequestContext) {
    return this.childrenService.listIncidents(ctx.tenantId!, ctx.userId);
  }

  @Post('safeguarding/incidents')
  @RequirePermissions('safeguarding:write')
  async createIncident(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(incidentCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.childrenService.createIncident(ctx.tenantId!, ctx.userId, body as never);
  }
}
