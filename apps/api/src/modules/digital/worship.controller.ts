import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { uuidSchema } from '@church-connect/validation';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { WorshipService } from './worship.service';

const songCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  author: z.string().trim().max(200).optional(),
  theme: z.string().trim().max(100).optional(),
  usualKey: z.string().trim().max(10).optional(),
  lyricsPreview: z.string().trim().max(2000).optional(),
});

const planCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  planDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'planDate must be YYYY-MM-DD'),
  branchId: uuidSchema.optional(),
  serviceId: uuidSchema.optional(),
  notes: z.string().trim().max(2000).optional(),
});

const planSongSchema = z.object({
  songId: uuidSchema,
  songKey: z.string().trim().max(10).optional(),
  notes: z.string().trim().max(500).optional(),
});

const planTeamSchema = z.object({
  memberId: uuidSchema,
  role: z.enum(['worship_leader', 'vocalist', 'keyboard', 'guitar', 'bass', 'drums', 'sound', 'media', 'usher']),
  notes: z.string().trim().max(500).optional(),
});

const planStatusSchema = z.object({
  status: z.enum(['draft', 'ready', 'completed']),
});

@ApiTags('worship')
@Controller('worship')
export class WorshipController {
  constructor(private readonly worshipService: WorshipService) {}

  // ── Song library ─────────────────────────────────────────────────────────

  @Get('songs')
  @RequirePermissions('worship:read')
  async songs(@CurrentContext() ctx: TenantRequestContext) {
    return this.worshipService.listSongs(ctx.tenantId!, ctx.userId);
  }

  @Post('songs')
  @RequirePermissions('worship:write')
  async createSong(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(songCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.worshipService.createSong(ctx.tenantId!, ctx.userId, body as never);
  }

  @Patch('songs/:id')
  @RequirePermissions('worship:write')
  async updateSong(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(songCreateSchema.partial())) body: Record<string, unknown>,
  ) {
    return this.worshipService.updateSong(ctx.tenantId!, ctx.userId, id, body as never);
  }

  @Delete('songs/:id')
  @RequirePermissions('worship:write')
  async deleteSong(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.worshipService.deleteSong(ctx.tenantId!, ctx.userId, id);
  }

  // ── Service plans ────────────────────────────────────────────────────────

  @Get('plans')
  @RequirePermissions('worship:read')
  async plans(
    @CurrentContext() ctx: TenantRequestContext,
    @Query('status') status?: string,
  ) {
    return this.worshipService.listPlans(ctx.tenantId!, ctx.userId, { status });
  }

  @Post('plans')
  @RequirePermissions('worship:write')
  async createPlan(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(planCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.worshipService.createPlan(ctx.tenantId!, ctx.userId, body as never);
  }

  @Get('plans/:id')
  @RequirePermissions('worship:read')
  async planDetail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.worshipService.planDetail(ctx.tenantId!, ctx.userId, id);
  }

  @Post('plans/:id/songs')
  @RequirePermissions('worship:write')
  async addSong(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) planId: string,
    @Body(new ZodValidationPipe(planSongSchema)) body: Record<string, unknown>,
  ) {
    return this.worshipService.addSongToPlan(ctx.tenantId!, ctx.userId, planId, body as never);
  }

  @Post('plans/:id/team')
  @RequirePermissions('worship:write')
  async assignTeam(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) planId: string,
    @Body(new ZodValidationPipe(planTeamSchema)) body: Record<string, unknown>,
  ) {
    return this.worshipService.assignTeamMember(ctx.tenantId!, ctx.userId, planId, body as never);
  }

  @Patch('plans/:id/status')
  @RequirePermissions('worship:write')
  async updateStatus(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) planId: string,
    @Body(new ZodValidationPipe(planStatusSchema)) body: { status: 'draft' | 'ready' | 'completed' },
  ) {
    return this.worshipService.updateStatus(ctx.tenantId!, ctx.userId, planId, body.status);
  }
}
