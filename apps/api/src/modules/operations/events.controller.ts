import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { eventCreateSchema, eventUpdateSchema, searchSchema, volunteerCreateSchema } from '@church-connect/validation';
import { uuidSchema } from '@church-connect/validation';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { EventsService } from './events.service';

// Audit round 3, M4: previously-raw registration bodies are schema-validated.
const registrationSchema = z.object({
  memberId: uuidSchema,
});

@ApiTags('events')
@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  @RequirePermissions('events:read')
  async list(
    @CurrentContext() ctx: TenantRequestContext,
    @Query('scope') scope?: string,
  ) {
    return this.eventsService.list(ctx.tenantId!, ctx.userId, { scope, page: 1, pageSize: 50 });
  }

  @Get(':id')
  @RequirePermissions('events:read')
  async detail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.eventsService.detail(ctx.tenantId!, ctx.userId, id);
  }

  @Post()
  @RequirePermissions('events:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(eventCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.eventsService.create(ctx.tenantId!, ctx.userId, body as never);
  }

  @Patch(':id')
  @RequirePermissions('events:write')
  async updateStatus(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(eventUpdateSchema.pick({ status: true }).partial())) body: { status?: string },
  ) {
    return this.eventsService.updateStatus(ctx.tenantId!, ctx.userId, id, body.status ?? 'published');
  }

  @Post(':id/register')
  @RequirePermissions('events:write')
  async register(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(registrationSchema)) body: { memberId: string },
  ) {
    return this.eventsService.register(ctx.tenantId!, ctx.userId, id, body.memberId);
  }

  @Post(':id/cancel')
  @RequirePermissions('events:write')
  async cancel(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(registrationSchema)) body: { memberId: string },
  ) {
    return this.eventsService.cancelRegistration(ctx.tenantId!, ctx.userId, id, body.memberId);
  }
}

@ApiTags('volunteers')
@Controller('volunteers')
export class VolunteersController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  @RequirePermissions('volunteers:read')
  async list(@CurrentContext() ctx: TenantRequestContext) {
    return this.eventsService.listVolunteers(ctx.tenantId!, ctx.userId);
  }

  @Post()
  @RequirePermissions('volunteers:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(volunteerCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.eventsService.createVolunteer(ctx.tenantId!, ctx.userId, body as never);
  }

  // ── Shift scheduling ─────────────────────────────────────────────────────

  @Get('shifts')
  @RequirePermissions('volunteers:read')
  async shifts(@CurrentContext() ctx: TenantRequestContext, @Query('scope') scope?: string) {
    return this.eventsService.listShifts(ctx.tenantId!, ctx.userId, scope === 'past' ? 'past' : 'upcoming');
  }

  @Post('shifts')
  @RequirePermissions('volunteers:write')
  async createShift(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(
      new ZodValidationPipe(
        z.object({
          eventId: uuidSchema,
          name: z.string().trim().min(1).max(120),
          startsAt: z.string().datetime(),
          endsAt: z.string().datetime().optional(),
          capacity: z.number().int().min(1).max(100).optional(),
        }),
      ),
    )
    body: { eventId: string; name: string; startsAt: string; endsAt?: string; capacity?: number },
  ) {
    return this.eventsService.createShift(ctx.tenantId!, ctx.userId, body);
  }

  @Post('shifts/:id/assign')
  @RequirePermissions('volunteers:write')
  async assign(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(z.object({ volunteerId: uuidSchema }))) body: { volunteerId: string },
  ) {
    return this.eventsService.assignShift(ctx.tenantId!, ctx.userId, id, body.volunteerId);
  }

  @Patch('assignments/:id')
  @RequirePermissions('volunteers:write')
  async respond(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(z.object({ status: z.enum(['confirmed', 'declined']) }))) body: { status: 'confirmed' | 'declined' },
  ) {
    return this.eventsService.respondToAssignment(ctx.tenantId!, ctx.userId, id, body.status);
  }
}
