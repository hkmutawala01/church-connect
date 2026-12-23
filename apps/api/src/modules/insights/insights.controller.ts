import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { InsightsService } from './insights.service';

const askSchema = z.object({ question: z.string().trim().min(3).max(500) });

/**
 * Insights (R3): branch comparison analytics + permission-aware assistant.
 * The assistant never widens access — every intent checks the caller's own
 * permission set before running its query.
 */
@ApiTags('insights')
@Controller()
export class InsightsController {
  constructor(private readonly insightsService: InsightsService) {}

  @Get('analytics/branches')
  @RequirePermissions('members:read')
  async branches(@CurrentContext() ctx: TenantRequestContext) {
    return this.insightsService.branchBreakdown(ctx.tenantId!);
  }

  @Get('assistant/intents')
  @RequirePermissions('members:read')
  intents(@CurrentContext() ctx: TenantRequestContext) {
    void ctx;
    return { items: this.insightsService.intentCatalog() };
  }

  @Post('assistant/ask')
  @RequirePermissions('members:read')
  async ask(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(askSchema)) body: { question: string },
  ) {
    return this.insightsService.ask(ctx.tenantId!, ctx.permissions, body.question);
  }
}
