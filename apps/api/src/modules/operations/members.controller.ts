import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
 memberCreateSchema,
 memberListSchema,
 memberUpdateSchema,
 uuidSchema} from '@church-connect/validation';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { MembersService } from './members.service';

@ApiTags('members')
@Controller('members')
export class MembersController {
  constructor(private readonly membersService: MembersService) {}

  @Get()
  @RequirePermissions('members:read')
  async list(
    @CurrentContext() ctx: TenantRequestContext,
    @Query(new ZodValidationPipe(memberListSchema)) query: Record<string, string>,
  ) {
    return this.membersService.list(ctx.tenantId!, ctx.userId, {
      q: query.q,
      status: query.status,
      branchId: query.branchId,
      page: Number(query.page ?? 1),
      pageSize: Number(query.pageSize ?? 25),
    });
  }

  @Get(':id')
  @RequirePermissions('members:read')
  async detail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.membersService.detail(ctx.tenantId!, ctx.userId, id);
  }

  @Post()
  @RequirePermissions('members:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(memberCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.membersService.create(ctx.tenantId!, ctx.userId, body as never);
  }

  @Patch(':id')
  @RequirePermissions('members:write')
  async update(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(memberUpdateSchema)) body: Record<string, unknown>,
  ) {
    return this.membersService.update(ctx.tenantId!, ctx.userId, id, body as never);
  }
}
