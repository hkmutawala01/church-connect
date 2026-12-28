import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { attendanceSubmitSchema, sessionCreateSchema, uuidSchema } from '@church-connect/validation';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { AttendanceService } from './attendance.service';

@ApiTags('attendance')
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Get('services')
  @RequirePermissions('attendance:read')
  async services(@CurrentContext() ctx: TenantRequestContext) {
    return { items: await this.attendanceService.services(ctx.tenantId!, ctx.userId) };
  }

  @Get('sessions')
  @RequirePermissions('attendance:read')
  async sessions(
    @CurrentContext() ctx: TenantRequestContext,
    @Query('serviceId') serviceId?: string,
    @Query('from') from?: string,
  ) {
    return this.attendanceService.sessions(ctx.tenantId!, ctx.userId, { serviceId, from });
  }

  @Get('sessions/:id')
  @RequirePermissions('attendance:read')
  async sessionDetail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.attendanceService.sessionDetail(ctx.tenantId!, ctx.userId, id);
  }

  @Get('trends')
  @RequirePermissions('attendance:read')
  async trends(@CurrentContext() ctx: TenantRequestContext) {
    return this.attendanceService.trends(ctx.tenantId!, ctx.userId);
  }

  @Post('sessions')
  @RequirePermissions('attendance:write')
  async createSession(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(sessionCreateSchema)) body: { serviceId: string; sessionDate: string },
  ) {
    return this.attendanceService.ensureSession(ctx.tenantId!, ctx.userId, body.serviceId, body.sessionDate);
  }

  @Post('sessions/:id/submit')
  @RequirePermissions('attendance:write')
  async submit(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(attendanceSubmitSchema))
    body: { memberIds: string[]; headcounts: { category: string; count: number }[] },
  ) {
    return this.attendanceService.submit(ctx.tenantId!, ctx.userId, id, body);
  }

  @Delete('sessions/:id')
  @RequirePermissions('attendance:write')
  async deleteSession(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.attendanceService.deleteSession(ctx.tenantId!, ctx.userId, id);
  }
}
