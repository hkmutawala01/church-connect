import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
 followupCreateSchema,
 paginationSchema,
 searchSchema,
 visitorCreateSchema,
 uuidSchema} from '@church-connect/validation';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { VisitorsService } from './visitors.service';

// Audit round 3, M4: previously-raw follow-up body is schema-validated.
const followupCompleteSchema = z.object({
  notes: z.string().trim().max(4000).optional(),
});

@ApiTags('visitors')
@Controller('visitors')
export class VisitorsController {
  constructor(private readonly visitorsService: VisitorsService) {}

  @Get()
  @RequirePermissions('visitors:read')
  async list(
    @CurrentContext() ctx: TenantRequestContext,
    @Query(new ZodValidationPipe(paginationSchema)) query: Record<string, string>,
  ) {
    return this.visitorsService.list(
      ctx.tenantId!,
      ctx.userId,
      {
        page: Number(query.page ?? 1),
        pageSize: Number(query.pageSize ?? 25),
      },
      ctx.branchId,
    );
  }

  @Get('followups')
  @RequirePermissions('visitors:read')
  async followups(
    @CurrentContext() ctx: TenantRequestContext,
    @Query('status') status?: string,
  ) {
    return this.visitorsService.followups(ctx.tenantId!, ctx.userId, {
      page: 1,
      pageSize: 100,
      status,
    });
  }

  @Get('services')
  @RequirePermissions('visitors:read')
  async services(@CurrentContext() ctx: TenantRequestContext) {
    return { items: await this.visitorsService.services(ctx.tenantId!, ctx.userId) };
  }

  @Post()
  @RequirePermissions('visitors:write')
  async recordVisit(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(visitorCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.visitorsService.recordVisit(ctx.tenantId!, ctx.userId, body as never);
  }

  @Post('followups')
  @RequirePermissions('visitors:write')
  async createFollowup(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(followupCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.visitorsService.createFollowup(ctx.tenantId!, ctx.userId, body as never);
  }

  @Patch('followups/:id/complete')
  @RequirePermissions('visitors:write')
  async completeFollowup(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(followupCompleteSchema)) body: { notes?: string },
  ) {
    return this.visitorsService.completeFollowup(ctx.tenantId!, ctx.userId, id, body?.notes);
  }
}
