import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  groupCreateSchema,
  groupUpdateSchema,
  memberRefSchema,
  ministryCreateSchema,
  ministryUpdateSchema,
  uuidSchema,
} from '@church-connect/validation';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { MinistriesService } from './ministries.service';

@ApiTags('ministries')
@Controller('ministries')
export class MinistriesController {
  constructor(private readonly ministriesService: MinistriesService) {}

  @Get()
  @RequirePermissions('ministries:read')
  async list(@CurrentContext() ctx: TenantRequestContext) {
    return this.ministriesService.listMinistries(ctx.tenantId!, ctx.userId);
  }

  @Get('members/search')
  @RequirePermissions('members:read')
  async searchMembers(@CurrentContext() ctx: TenantRequestContext, @Query('q') q = '') {
    return this.ministriesService.searchMembers(ctx.tenantId!, ctx.userId, q);
  }

  @Get(':id')
  @RequirePermissions('ministries:read')
  async detail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.ministriesService.ministryDetail(ctx.tenantId!, ctx.userId, id);
  }

  @Post()
  @RequirePermissions('ministries:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(ministryCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.ministriesService.createMinistry(ctx.tenantId!, ctx.userId, body as never);
  }

  @Patch(':id')
  @RequirePermissions('ministries:write')
  async update(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(ministryUpdateSchema)) body: Record<string, unknown>,
  ) {
    return this.ministriesService.updateMinistry(ctx.tenantId!, ctx.userId, id, body as never);
  }

  @Delete(':id')
  @RequirePermissions('ministries:write')
  async remove(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.ministriesService.removeMinistry(ctx.tenantId!, ctx.userId, id);
  }

  @Post(':id/members')
  @RequirePermissions('ministries:write')
  async addMember(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(memberRefSchema)) body: { memberId: string; role?: string },
  ) {
    return this.ministriesService.addMinistryMember(ctx.tenantId!, ctx.userId, id, body.memberId, body.role);
  }

  @Delete(':id/members/:memberId')
  @RequirePermissions('ministries:write')
  async removeMember(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Param('memberId', new ZodValidationPipe(uuidSchema)) memberId: string,
  ) {
    return this.ministriesService.removeMinistryMember(ctx.tenantId!, ctx.userId, id, memberId);
  }
}

@ApiTags('groups')
@Controller('groups')
export class GroupsController {
  constructor(private readonly ministriesService: MinistriesService) {}

  @Get()
  @RequirePermissions('groups:read')
  async list(@CurrentContext() ctx: TenantRequestContext) {
    return this.ministriesService.listGroups(ctx.tenantId!, ctx.userId);
  }

  @Get(':id')
  @RequirePermissions('groups:read')
  async detail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.ministriesService.groupDetail(ctx.tenantId!, ctx.userId, id);
  }

  @Post()
  @RequirePermissions('groups:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(groupCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.ministriesService.createGroup(ctx.tenantId!, ctx.userId, body as never);
  }

  @Patch(':id')
  @RequirePermissions('groups:write')
  async update(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(groupUpdateSchema)) body: Record<string, unknown>,
  ) {
    return this.ministriesService.updateGroup(ctx.tenantId!, ctx.userId, id, body as never);
  }

  @Delete(':id')
  @RequirePermissions('groups:write')
  async remove(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.ministriesService.removeGroup(ctx.tenantId!, ctx.userId, id);
  }

  @Post(':id/members')
  @RequirePermissions('groups:write')
  async addMember(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(memberRefSchema)) body: { memberId: string },
  ) {
    return this.ministriesService.addGroupMember(ctx.tenantId!, ctx.userId, id, body.memberId);
  }

  @Delete(':id/members/:memberId')
  @RequirePermissions('groups:write')
  async removeMember(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Param('memberId', new ZodValidationPipe(uuidSchema)) memberId: string,
  ) {
    return this.ministriesService.removeGroupMember(ctx.tenantId!, ctx.userId, id, memberId);
  }
}
