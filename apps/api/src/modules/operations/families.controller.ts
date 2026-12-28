import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { familyAddMemberSchema, familyCreateSchema, familyUpdateSchema, searchSchema, uuidSchema } from '@church-connect/validation';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { FamiliesService } from './families.service';

@ApiTags('families')
@Controller('families')
export class FamiliesController {
  constructor(private readonly familiesService: FamiliesService) {}

  @Get()
  @RequirePermissions('families:read')
  async list(
    @CurrentContext() ctx: TenantRequestContext,
    @Query(new ZodValidationPipe(searchSchema)) query: Record<string, string>,
  ) {
    return this.familiesService.list(ctx.tenantId!, ctx.userId, {
      page: Number(query.page ?? 1),
      pageSize: Number(query.pageSize ?? 25),
      q: query.q,
    });
  }

  @Get(':id')
  @RequirePermissions('families:read')
  async detail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.familiesService.detail(ctx.tenantId!, ctx.userId, id);
  }

  @Post()
  @RequirePermissions('families:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(familyCreateSchema)) body: { familyName: string; notes?: string },
  ) {
    return this.familiesService.create(ctx.tenantId!, ctx.userId, body);
  }

  @Patch(':id')
  @RequirePermissions('families:write')
  async update(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(familyUpdateSchema)) body: { familyName?: string; notes?: string },
  ) {
    return this.familiesService.update(ctx.tenantId!, ctx.userId, id, body);
  }

  @Delete(':id')
  @RequirePermissions('families:write')
  async remove(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.familiesService.remove(ctx.tenantId!, ctx.userId, id);
  }

  @Post(':id/members')
  @RequirePermissions('families:write')
  async addMember(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(familyAddMemberSchema))
    body: { memberId: string; relationship: string; isPrimary: boolean },
  ) {
    return this.familiesService.addMember(ctx.tenantId!, ctx.userId, id, body);
  }

  @Delete(':id/members/:memberId')
  @RequirePermissions('families:write')
  async removeMember(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Param('memberId', new ZodValidationPipe(uuidSchema)) memberId: string,
  ) {
    return this.familiesService.removeMember(ctx.tenantId!, ctx.userId, id, memberId);
  }
}
