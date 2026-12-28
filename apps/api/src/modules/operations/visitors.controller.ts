import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  followupCreateSchema,
  paginationSchema,
  visitorCreateSchema,
  visitorUpdateSchema,
  uuidSchema,
} from '@church-connect/validation';
import { BranchScoped, CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { VisitorsService } from './visitors.service';

// Audit round 3, M4: previously-raw follow-up body is schema-validated.
const followupCompleteSchema = z.object({
  notes: z.string().trim().max(4000).optional(),
});
const followupListSchema = paginationSchema.extend({ status: z.enum(['pending', 'completed', 'cancelled']).optional() });

@ApiTags('visitors')
@Controller('visitors')
export class VisitorsController {
  constructor(private readonly visitorsService: VisitorsService) {}

  @Get()
  @BranchScoped()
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
  @BranchScoped()
  @RequirePermissions('visitors:read')
  async followups(
    @CurrentContext() ctx: TenantRequestContext,
    @Query(new ZodValidationPipe(followupListSchema)) query: { status?: string },
  ) {
    return this.visitorsService.followups(ctx.tenantId!, ctx.userId, {
      page: 1,
      pageSize: 100,
      status: query.status,
    }, ctx.branchId);
  }

  @Get('services')
  @BranchScoped()
  @RequirePermissions('visitors:read')
  async services(@CurrentContext() ctx: TenantRequestContext) {
    return { items: await this.visitorsService.services(ctx.tenantId!, ctx.userId, ctx.branchId) };
  }

  @Post()
  @BranchScoped()
  @RequirePermissions('visitors:write')
  async recordVisit(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(visitorCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.visitorsService.recordVisit(ctx.tenantId!, ctx.userId, body as never, ctx.branchId);
  }

  @Post('followups')
  @BranchScoped()
  @RequirePermissions('visitors:write')
  async createFollowup(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(followupCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.visitorsService.createFollowup(ctx.tenantId!, ctx.userId, body as never, ctx.branchId);
  }

  @Patch('followups/:id/complete')
  @BranchScoped()
  @RequirePermissions('visitors:write')
  async completeFollowup(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(followupCompleteSchema)) body: { notes?: string },
  ) {
    return this.visitorsService.completeFollowup(ctx.tenantId!, ctx.userId, id, body?.notes, ctx.branchId);
  }

  @Patch(':id')
  @BranchScoped()
  @RequirePermissions('visitors:write')
  async updateVisitor(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(visitorUpdateSchema)) body: Record<string, unknown>,
  ) {
    return this.visitorsService.updateVisitor(ctx.tenantId!, ctx.userId, id, body as never, ctx.branchId);
  }

  @Post(':id/convert')
  @BranchScoped()
  @RequirePermissions('visitors:write')
  async convertToMember(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.visitorsService.convertToMember(ctx.tenantId!, ctx.userId, id, ctx.branchId);
  }

  @Delete('followups/:id')
  @BranchScoped()
  @RequirePermissions('visitors:write')
  async deleteFollowup(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.visitorsService.deleteFollowup(ctx.tenantId!, ctx.userId, id, ctx.branchId);
  }
}
