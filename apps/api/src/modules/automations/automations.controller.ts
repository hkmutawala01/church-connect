import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { uuidSchema } from '@church-connect/validation';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { AutomationService } from './automations.service';

const ruleCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  trigger: z.enum(['visitor_followups_overdue', 'giving_lapsed', 'pastoral_case_stale']),
  params: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
  recipients: z.enum(['owner', 'assigned', 'pastors']).optional(),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(500),
  enabled: z.boolean().optional(),
});

const ruleUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(120).optional(),
  body: z.string().trim().min(1).max(500).optional(),
  recipients: z.enum(['owner', 'assigned', 'pastors']).optional(),
  params: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
  enabled: z.boolean().optional(),
});

/**
 * Automation rules (R3): tenant staff configure daily notification rules.
 * Config permissions follow the church-settings surface; the runner itself
 * lives in the job worker (JobService → AutomationService.evaluateRule).
 */
@ApiTags('automations')
@Controller('automations')
export class AutomationsController {
  constructor(private readonly automationService: AutomationService) {}

  @Get('rules')
  @RequirePermissions('settings:read')
  async list(@CurrentContext() ctx: TenantRequestContext) {
    const items = await this.automationService.listRules(ctx.tenantId!);
    return { items };
  }

  @Post('rules')
  @RequirePermissions('settings:write')
  async create(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(ruleCreateSchema)) body: z.infer<typeof ruleCreateSchema>,
  ) {
    return this.automationService.createRule(ctx.tenantId!, ctx.userId, body);
  }

  // Audit round 3, H1: rules control notification text sent to leaders —
  // editing and deleting them are privileged actions. Every route on this
  // controller now requires an explicit permission (deny by default).
  @Patch('rules/:id')
  @RequirePermissions('settings:write')
  async update(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(ruleUpdateSchema)) body: z.infer<typeof ruleUpdateSchema>,
  ) {
    return this.automationService.updateRule(ctx.tenantId!, ctx.userId, id, body);
  }

  @Delete('rules/:id')
  @RequirePermissions('settings:write')
  async remove(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    await this.automationService.deleteRule(ctx.tenantId!, ctx.userId, id);
    return { ok: true };
  }
}
