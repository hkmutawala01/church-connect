import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
 memberCreateSchema,
 memberListSchema,
 memberUpdateSchema,
 uuidSchema} from '@church-connect/validation';
import { BranchScoped, CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { MembersService } from './members.service';
import { AuditService } from '../../common/audit.service';

@ApiTags('members')
@Controller('members')
export class MembersController {
  constructor(
    private readonly membersService: MembersService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @BranchScoped()
  @RequirePermissions('members:read')
  async list(
    @CurrentContext() ctx: TenantRequestContext,
    @Query(new ZodValidationPipe(memberListSchema)) query: Record<string, string>,
  ) {
    return this.membersService.list(
      ctx.tenantId!,
      ctx.userId,
      {
        q: query.q,
        status: query.status,
        branchId: query.branchId,
        page: Number(query.page ?? 1),
      pageSize: Number(query.pageSize ?? 25),
      },
      ctx.branchId,
    );
  }

  @Get(':id')
  @BranchScoped()
  @RequirePermissions('members:read')
  async detail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.membersService.detail(ctx.tenantId!, ctx.userId, id, ctx.branchId);
  }

  @Post()
  @BranchScoped()
  @RequirePermissions('members:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(memberCreateSchema)) body: Record<string, unknown>,
  ) {
    const created = await this.membersService.create(ctx.tenantId!, ctx.userId, body as never, ctx.branchId);
    // H8 (audit round 5): member edits are audit-logged.
    await this.audit.record({
      action: 'members.member_created',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'member',
      resourceId: created.id,
      metadata: { membershipNumber: created.membershipNumber, name: `${created.firstName} ${created.lastName}`, status: created.status },
    });
    return created;
  }

  @Patch(':id')
  @BranchScoped()
  @RequirePermissions('members:write')
  async update(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(memberUpdateSchema)) body: Record<string, unknown>,
  ) {
    const updated = await this.membersService.update(ctx.tenantId!, ctx.userId, id, body as never, ctx.branchId);
    // H8 (audit round 5): member edits are audit-logged — record WHICH
    // fields changed, never their values (members may edit sensitive data).
    await this.audit.record({
      action: 'members.member_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'member',
      resourceId: id,
      metadata: { changedFields: Object.keys(body), status: updated.status },
    });
    return updated;
  }

  @Delete(':id')
  @BranchScoped()
  @RequirePermissions('members:write')
  async archive(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    const archived = await this.membersService.archive(ctx.tenantId!, ctx.userId, id, ctx.branchId);
    await this.audit.record({
      action: 'members.member_archived',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'member',
      resourceId: id,
      metadata: { membershipNumber: archived.membershipNumber, status: archived.status },
    });
    return archived;
  }
}
