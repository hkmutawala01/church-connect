import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { and, eq, isNull, or } from 'drizzle-orm';
import {
 memberCreateSchema,
 memberListSchema,
 memberUpdateSchema,
 uuidSchema} from '@church-connect/validation';
import { type Db, mediaAssets, members, runAsTenant } from '@church-connect/database';
import { BranchScoped, CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { DB } from '../../common/tokens';
import { MembersService } from './members.service';
import { AuditService } from '../../common/audit.service';
import {
  MAX_IMAGE_UPLOAD_BYTES,
  assertValidImageUpload,
  normaliseImageMime,
  readMediaFile,
  saveMediaFile,
} from '../digital/storage';

@ApiTags('members')
@Controller('members')
export class MembersController {
  constructor(
    private readonly membersService: MembersService,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Db,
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

  /** Upload a profile photo for a member (JPEG, PNG, WebP, GIF; max 5 MB). */
  @Post(':id/photo')
  @BranchScoped()
  @RequirePermissions('members:write')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_UPLOAD_BYTES },
    }),
  )
  async uploadPhoto(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('No image was uploaded (expected multipart field "file").');
    }
    try {
      assertValidImageUpload({ buffer: file.buffer, mimeType: file.mimetype, originalname: file.originalname });
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
    // Verify member exists and is within the actor's branch scope first.
    await this.membersService.detail(ctx.tenantId!, ctx.userId, id, ctx.branchId);

    const stored = saveMediaFile(
      ctx.tenantId!,
      file.originalname,
      file.buffer,
      normaliseImageMime(file.mimetype),
    );
    const result = await runAsTenant(this.db, ctx.tenantId!, async (tx) => {
      const [asset] = await tx
        .insert(mediaAssets)
        .values({
          tenantId: ctx.tenantId!,
          storageKey: stored.storageKey,
          mediaType: 'image',
          title: `member-photo:${id}`,
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
        })
        .returning({ id: mediaAssets.id });
      const photoUrl = `/api/v1/members/${id}/photo?v=${asset.id}`;
      await tx
        .update(members)
        .set({ photoUrl, updatedAt: new Date() })
        .where(and(eq(members.id, id), eq(members.tenantId, ctx.tenantId!)));
      return { mediaId: asset.id, photoUrl };
    }, ctx.userId);

    await this.audit.record({
      action: 'members.photo_uploaded',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'member',
      resourceId: id,
      metadata: { mediaId: result.mediaId, sizeBytes: stored.sizeBytes },
    });
    return result;
  }

  /** Stream the member's profile photo (authenticated & tenant/branch-scoped). */
  @Get(':id/photo')
  @BranchScoped()
  @RequirePermissions('members:read')
  async getPhoto(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Query('v') assetId: string | undefined,
    @Res() res: Response,
  ) {
    const branchFilter = ctx.branchId
      ? and(eq(members.id, id), eq(members.tenantId, ctx.tenantId!), or(eq(members.branchId, ctx.branchId), isNull(members.branchId)))
      : and(eq(members.id, id), eq(members.tenantId, ctx.tenantId!));
    const found = await runAsTenant(this.db, ctx.tenantId!, async (tx) => {
      const [member] = await tx.select({ photoUrl: members.photoUrl }).from(members).where(branchFilter).limit(1);
      if (!member?.photoUrl) return null;
      const targetId = assetId && uuidSchema.safeParse(assetId).success
        ? assetId
        : member.photoUrl.split('?v=')[1];
      if (!targetId || !uuidSchema.safeParse(targetId).success) return null;
      const [asset] = await tx
        .select({ storageKey: mediaAssets.storageKey, mimeType: mediaAssets.mimeType })
        .from(mediaAssets)
        .where(and(eq(mediaAssets.id, targetId), eq(mediaAssets.tenantId, ctx.tenantId!), eq(mediaAssets.mediaType, 'image')))
        .limit(1);
      return asset ?? null;
    }, ctx.userId);

    if (!found) throw new NotFoundException('Photo not found.');
    let bytes: Buffer;
    try {
      bytes = readMediaFile(found.storageKey);
    } catch {
      throw new NotFoundException('Photo file not found.');
    }
    res.setHeader('Content-Type', normaliseImageMime(found.mimeType));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(bytes);
  }

  /** Remove a member's profile photo. */
  @Delete(':id/photo')
  @BranchScoped()
  @RequirePermissions('members:write')
  async removePhoto(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    const branchFilter = ctx.branchId
      ? and(eq(members.id, id), eq(members.tenantId, ctx.tenantId!), or(eq(members.branchId, ctx.branchId), isNull(members.branchId)))
      : and(eq(members.id, id), eq(members.tenantId, ctx.tenantId!));
    const updated = await runAsTenant(this.db, ctx.tenantId!, async (tx) => {
      const [row] = await tx
        .update(members)
        .set({ photoUrl: null, updatedAt: new Date() })
        .where(branchFilter)
        .returning({ id: members.id });
      return row ?? null;
    }, ctx.userId);
    if (!updated) throw new NotFoundException('Member not found.');
    await this.audit.record({
      action: 'members.photo_removed',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'member',
      resourceId: id,
    });
    return { ok: true };
  }
}
