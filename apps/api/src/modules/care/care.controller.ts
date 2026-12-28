import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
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
    const result = await this.careService.createPrayer(ctx.tenantId!, ctx.userId, body as never);
    await this.audit.record({
      action: 'care.prayer_created',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'prayer_request',
      resourceId: result.id,
      metadata: { visibility: result.visibility, isAnonymous: result.isAnonymous },
    });
    return result;
  }

  @Patch(':id')
  @RequirePermissions('prayer:write')
  async update(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(prayerPatchSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.careService.updatePrayer(ctx.tenantId!, ctx.userId, id, body as never);
    await this.audit.record({
      action: 'care.prayer_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'prayer_request',
      resourceId: id,
      metadata: { changedFields: Object.keys(body), status: result.status },
    });
    return result;
  }

  @Delete(':id')
  @RequirePermissions('prayer:write')
  async remove(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    const result = await this.careService.deletePrayer(ctx.tenantId!, ctx.userId, id);
    await this.audit.record({
      action: 'care.prayer_deleted',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'prayer_request',
      resourceId: id,
    });
    return result;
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
    const result = await this.careService.addCaseNote(
      ctx.tenantId!,
      ctx.userId,
      id,
      body.content,
      body.authorMemberId,
    );
    await this.audit.record({
      action: 'care.case_note_added',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'pastoral_case_note',
      resourceId: result.id,
      metadata: { caseId: id },
    });
    return result;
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
    const result = await this.careService.scheduleVisit(ctx.tenantId!, ctx.userId, body as never);
    await this.audit.record({
      action: 'care.visit_scheduled',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'pastoral_visit',
      resourceId: result.id,
      metadata: {
        caseId: result.caseId ?? null,
        memberId: result.memberId,
        visitType: result.visitType,
      },
    });
    return result;
  }

  @Patch('visits/:id/complete')
  @RequirePermissions('pastoral:write')
  async completeVisit(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(visitCompleteSchema)) body: { notes?: string },
  ) {
    const result = await this.careService.completeVisit(ctx.tenantId!, ctx.userId, id, body?.notes);
    await this.audit.record({
      action: 'care.visit_completed',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'pastoral_visit',
      resourceId: id,
    });
    return result;
  }

  @Patch('visits/:id')
  @RequirePermissions('pastoral:write')
  async updateVisit(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(z.object({
      visitType: z.enum(['home', 'hospital', 'office', 'phone', 'online']).optional(),
      scheduledAt: z.string().datetime().optional(),
      notes: z.string().trim().max(4000).optional(),
    }))) body: { visitType?: string; scheduledAt?: string; notes?: string },
  ) {
    const result = await this.careService.updateVisit(ctx.tenantId!, ctx.userId, id, body);
    await this.audit.record({
      action: 'care.visit_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'pastoral_visit',
      resourceId: id,
      metadata: { changedFields: Object.keys(body) },
    });
    return result;
  }

  @Delete('visits/:id')
  @RequirePermissions('pastoral:write')
  async deleteVisit(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    const result = await this.careService.deleteVisit(ctx.tenantId!, ctx.userId, id);
    await this.audit.record({
      action: 'care.visit_deleted',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'pastoral_visit',
      resourceId: id,
    });
    return result;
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
    const result = await this.careService.createWelfareCase(ctx.tenantId!, ctx.userId, body as never);
    await this.audit.record({
      action: 'welfare.case_created',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'welfare_case',
      resourceId: result.id,
      metadata: { caseType: result.caseType, requestedAmount: result.requestedAmount ?? null },
    });
    return result;
  }

  @Patch(':id')
  @RequirePermissions('welfare:write')
  async update(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(z.object({
      status: z.enum(['open', 'in_progress', 'assisted', 'resolved', 'closed']).optional(),
      description: z.string().trim().max(4000).optional(),
      requestedAmount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).optional(),
    }))) body: { status?: string; description?: string; requestedAmount?: string },
  ) {
    const result = await this.careService.updateWelfareCase(ctx.tenantId!, ctx.userId, id, body);
    await this.audit.record({
      action: 'welfare.case_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'welfare_case',
      resourceId: id,
      metadata: { changedFields: Object.keys(body), status: result.status },
    });
    return result;
  }

  @Post(':id/assessments')
  @RequirePermissions('welfare:write')
  async assess(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(welfareAssessmentSchema)) body: { needsLevel: string; notes?: string; assessorMemberId?: string },
  ) {
    const result = await this.careService.assessWelfare(ctx.tenantId!, ctx.userId, id, body);
    await this.audit.record({
      action: 'welfare.case_assessed',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'welfare_assessment',
      resourceId: result.id,
      metadata: { caseId: id, needsLevel: result.needsLevel },
    });
    return result;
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
    private readonly audit: AuditService,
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
    const result = await this.childrenService.createChild(ctx.tenantId!, ctx.userId, body as never);
    await this.audit.record({
      action: 'children.child_created',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'child',
      resourceId: result.id,
    });
    return result;
  }

  @Patch(':id')
  @RequirePermissions('children:write')
  async updateChild(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(z.object({
      firstName: z.string().trim().min(1).max(80).optional(),
      lastName: z.string().trim().min(1).max(80).optional(),
      dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      notes: z.string().trim().max(1000).optional(),
    }))) body: { firstName?: string; lastName?: string; dateOfBirth?: string; notes?: string },
  ) {
    const result = await this.childrenService.updateChild(ctx.tenantId!, ctx.userId, id, body);
    await this.audit.record({
      action: 'children.child_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'child',
      resourceId: id,
      metadata: { changedFields: Object.keys(body) },
    });
    return result;
  }

  @Delete(':id/pickups/:pickupId')
  @RequirePermissions('children:write')
  async deletePickup(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Param('pickupId', new ZodValidationPipe(uuidSchema)) pickupId: string,
  ) {
    const result = await this.childrenService.deletePickup(ctx.tenantId!, ctx.userId, id, pickupId);
    await this.audit.record({
      action: 'children.pickup_removed',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'authorized_pickup',
      resourceId: pickupId,
      metadata: { childId: id },
    });
    return result;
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
    const result = await this.childrenService.addPickup(ctx.tenantId!, ctx.userId, id, body);
    await this.audit.record({
      action: 'children.pickup_authorized',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'authorized_pickup',
      resourceId: result.id,
      metadata: { childId: id, linkedToMember: Boolean(body.pickupMemberId) },
    });
    return result;
  }

  /** Mark an authorized pickup as identity-verified. */
  @Patch('pickups/:id/verify')
  @RequirePermissions('children:write')
  async verifyPickup(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    const result = await this.childrenService.verifyPickup(ctx.tenantId!, ctx.userId, id);
    await this.audit.record({
      action: 'children.pickup_verified',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'authorized_pickup',
      resourceId: id,
      metadata: { verificationStatus: result.verificationStatus },
    });
    return result;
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
    const result = await this.childrenService.createIncident(ctx.tenantId!, ctx.userId, body as never);
    await this.audit.record({
      action: 'safeguarding.incident_created',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'safeguarding_incident',
      resourceId: result.id,
      metadata: {
        childId: typeof body.childId === 'string' ? body.childId : null,
        severity: typeof body.severity === 'string' ? body.severity : 'medium',
      },
    });
    return result;
  }
}
