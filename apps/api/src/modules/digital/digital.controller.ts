import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import type { Response } from 'express';
import { uuidSchema } from '@church-connect/validation';
import { CurrentContext, Public, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { DigitalService } from './digital.service';
import { JobService } from './job.service';
import {
  MAX_AUDIO_UPLOAD_BYTES,
  assertValidAudioUpload,
  looksLikeAudio,
  normaliseAudioMime,
  readMediaFile,
  saveMediaFile,
} from './storage';
import {
  type Db,
  mediaAssets,
  runAsPublic,
  runAsTenant,
  sermons,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { Inject } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

// Audit round 3, M4: previously-raw discipleship bodies are validated.
const discipleshipProgressSchema = z.object({
  memberId: uuidSchema,
  planId: uuidSchema,
  dayNumber: z.number().int().min(1).max(366),
});

const discipleshipPlanSchema = z.object({
  memberId: uuidSchema,
});

const sermonCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).optional(),
  seriesId: uuidSchema.optional(),
  speakerMemberId: uuidSchema.optional(),
  scriptureRef: z.string().trim().max(200).optional(),
  preachedAt: z.string().datetime().optional(),
});

const announcementSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(4000),
  audience: z.enum(['all', 'members', 'leaders']).default('all'),
});

const campaignSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(2000),
  channel: z.enum(['in_app', 'email', 'sms']).default('in_app'),
});

@ApiTags('sermons')
@Controller('sermons')
export class SermonsController {
  constructor(
    private readonly digitalService: DigitalService,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get()
  @RequirePermissions('media:read')
  async list(@CurrentContext() ctx: TenantRequestContext, @Query('status') status?: string) {
    return this.digitalService.listSermons(ctx.tenantId!, ctx.userId, { status });
  }

  @Get('series')
  @RequirePermissions('media:read')
  async series(@CurrentContext() ctx: TenantRequestContext) {
    return this.digitalService.listSeries(ctx.tenantId!, ctx.userId);
  }

  @Post()
  @RequirePermissions('media:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(sermonCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.digitalService.createSermon(ctx.tenantId!, ctx.userId, body as never);
  }

  @Post(':id/publish')
  @RequirePermissions('media:write')
  async publish(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.digitalService.publishSermon(ctx.tenantId!, ctx.userId, id);
  }

  @Patch(':id')
  @RequirePermissions('media:write')
  async update(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(sermonCreateSchema.partial().extend({
      status: z.enum(['draft', 'published', 'archived']).optional(),
    }))) body: Record<string, unknown>,
  ) {
    return this.digitalService.updateSermon(ctx.tenantId!, ctx.userId, id, body as never);
  }

  @Delete(':id')
  @RequirePermissions('media:write')
  async remove(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.digitalService.deleteSermon(ctx.tenantId!, ctx.userId, id);
  }

  /**
   * Audio upload (multipart) — tenant-prefixed storage key.
   *
   * Audit round 3, H2: the file must BE audio, not just claim to be — MIME
   * allowlist + extension allowlist + size cap + magic-byte content check.
   * An HTML payload is rejected here, so it can never be published and
   * served as text/html from the public stream route.
   */
  @Post(':id/audio')
  @RequirePermissions('media:write')
  @UseInterceptors(
    FileInterceptor('file', {
      // Belt (multer) and braces (assertValidAudioUpload) on the size cap.
      limits: { fileSize: MAX_AUDIO_UPLOAD_BYTES },
    }),
  )
  async uploadAudio(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) sermonId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('No file was uploaded (expected multipart field "file").');
    }
    try {
      assertValidAudioUpload({ buffer: file.buffer, mimeType: file.mimetype, originalname: file.originalname });
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
    const stored = saveMediaFile(
      ctx.tenantId!,
      file.originalname,
      file.buffer,
      normaliseAudioMime(file.mimetype),
    );
    return runAsTenant(this.db, ctx.tenantId!, async (tx) => {
      const [asset] = await tx
        .insert(mediaAssets)
        .values({
          tenantId: ctx.tenantId!,
          storageKey: stored.storageKey,
          mediaType: 'audio',
          title: file.originalname,
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
        })
        .returning({ id: mediaAssets.id });
      const [updated] = await tx
        .update(sermons)
        .set({ audioMediaId: asset.id })
        .where(and(eq(sermons.id, sermonId), eq(sermons.tenantId, ctx.tenantId!)))
        .returning({ id: sermons.id });
      return { mediaId: asset.id, storageKey: stored.storageKey, sermonId: updated?.id ?? sermonId };
    }, ctx.userId);
  }
}

@ApiTags('media')
@Controller('media')
export class MediaController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Stream a media asset. Public access is allowed ONLY when the asset is
   * the audio of a PUBLISHED sermon (enforced by the media_public_read RLS
   * policy — drafts stay private even if the URL leaks).
   */
  @Public()
  @Get(':id/stream')
  async stream(@Param('id', new ZodValidationPipe(uuidSchema)) id: string, @Res() res: Response) {
    const asset = await runAsPublic(this.db, async (tx) => {
      const rows = await tx
        .select({ storageKey: mediaAssets.storageKey, mimeType: mediaAssets.mimeType })
        .from(mediaAssets)
        .where(eq(mediaAssets.id, id))
        .limit(1);
      return rows[0] ?? null;
    });
    if (!asset) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Media not available publicly.' } });
      return;
    }
    const buffer = readMediaFile(asset.storageKey);
    // Audit round 3, H2: never serve stored client-claimed content types
    // inline. Sniffed audio streams as audio with nosniff + sandbox; anything
    // else (legacy non-audio assets) is forced to a download.
    const isAudio = looksLikeAudio(buffer);
    if (isAudio) {
      res.setHeader('Content-Type', normaliseAudioMime(asset.mimeType));
      res.setHeader('Content-Disposition', 'inline');
    } else {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', 'attachment');
    }
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.send(buffer);
  }
}

@ApiTags('discipleship')
@Controller('discipleship')
export class DiscipleshipController {
  constructor(private readonly digitalService: DigitalService) {}

  @Get('plans')
  @RequirePermissions('discipleship:read')
  async plans(@CurrentContext() ctx: TenantRequestContext) {
    return this.digitalService.listPlans(ctx.tenantId!, ctx.userId);
  }

  @Post('plans/progress')
  @RequirePermissions('discipleship:write')
  async markProgress(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(discipleshipProgressSchema)) body: { memberId: string; planId: string; dayNumber: number },
  ) {
    return this.digitalService.markReadingDay(ctx.tenantId!, ctx.userId, body);
  }

  @Get('courses')
  @RequirePermissions('discipleship:read')
  async courses(@CurrentContext() ctx: TenantRequestContext) {
    return this.digitalService.listCourses(ctx.tenantId!, ctx.userId);
  }

  @Get('courses/:id')
  @RequirePermissions('discipleship:read')
  async courseDetail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.digitalService.courseDetail(ctx.tenantId!, ctx.userId, id);
  }

  @Post('courses/:id/enroll')
  @RequirePermissions('discipleship:write')
  async enroll(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(discipleshipPlanSchema)) body: { memberId: string },
  ) {
    return this.digitalService.enroll(ctx.tenantId!, ctx.userId, id, body.memberId);
  }
}

@ApiTags('comms')
@Controller('comms')
export class CommsController {
  constructor(
    private readonly digitalService: DigitalService,
    private readonly jobs: JobService,
  ) {}

  @Get('announcements')
  @RequirePermissions('comms:read')
  async announcements(@CurrentContext() ctx: TenantRequestContext) {
    return this.digitalService.listAnnouncements(ctx.tenantId!, ctx.userId);
  }

  @Post('announcements')
  @RequirePermissions('comms:write')
  async createAnnouncement(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(announcementSchema)) body: Record<string, unknown>,
  ) {
    return this.digitalService.createAnnouncement(ctx.tenantId!, ctx.userId, body as never);
  }

  @Patch('announcements/:id')
  @RequirePermissions('comms:write')
  async updateAnnouncement(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(announcementSchema.partial())) body: Record<string, unknown>,
  ) {
    return this.digitalService.updateAnnouncement(ctx.tenantId!, ctx.userId, id, body as never);
  }

  @Delete('announcements/:id')
  @RequirePermissions('comms:write')
  async deleteAnnouncement(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.digitalService.deleteAnnouncement(ctx.tenantId!, ctx.userId, id);
  }

  @Get('campaigns')
  @RequirePermissions('comms:read')
  async campaigns(@CurrentContext() ctx: TenantRequestContext) {
    return this.digitalService.listCampaigns(ctx.tenantId!, ctx.userId);
  }

  /** Creates the campaign and queues async dispatch via the job worker. */
  @Post('campaigns')
  @RequirePermissions('comms:write')
  async createCampaign(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(campaignSchema)) body: Record<string, unknown>,
  ) {
    return this.digitalService.createCampaign(ctx.tenantId!, ctx.userId, body as never);
  }

  @Get('notifications')
  @RequirePermissions('comms:read')
  async notifications(@CurrentContext() ctx: TenantRequestContext, @Query('memberId') memberId?: string) {
    return this.digitalService.listNotifications(ctx.tenantId!, ctx.userId, memberId);
  }

  @Patch('notifications/:id/read')
  @RequirePermissions('comms:read')
  async markRead(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.digitalService.markNotificationRead(ctx.tenantId!, ctx.userId, id);
  }

  @Get('audience')
  @RequirePermissions('comms:read')
  async audience(@CurrentContext() ctx: TenantRequestContext) {
    return this.digitalService.audienceSize(ctx.tenantId!, ctx.userId);
  }

  @Get('jobs')
  @RequirePermissions('comms:read')
  async jobStats() {
    return this.jobs.stats();
  }
}
