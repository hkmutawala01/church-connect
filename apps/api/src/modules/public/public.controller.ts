import { Body, Controller, Get, HttpCode, HttpStatus, HttpException, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { slugField } from '@church-connect/validation';
import type { Request } from 'express';
import { Public } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { clientIpOf, RateLimitService } from '../../common/rate-limit.service';
import { PublicTenantService } from './public-tenant.service';
import { PublicIntakeService } from './public-intake.service';

const visitorRegistrationSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(20).optional(),
  email: z.string().trim().email().max(200).optional(),
  note: z.string().trim().max(1000).optional(),
});

const prayerRequestSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().trim().min(5).max(4000),
  isAnonymous: z.boolean().optional(),
});

@ApiTags('public')
@Controller('public')
export class PublicController {
  constructor(
    private readonly tenantService: PublicTenantService,
    private readonly intakeService: PublicIntakeService,
    private readonly rateLimit: RateLimitService,
  ) {}

  /** Church directory for the mobile app's church-selection screen. */
  @Public()
  @Get('tenants')
  async tenants() {
    const items = await this.tenantService.listTenants();
    return { items };
  }

  /** Everything the public website needs to render a church's site. */
  @Public()
  @Get('tenant/:slug')
  async tenant(@Param('slug', new ZodValidationPipe(slugField)) slug: string) {
    return this.tenantService.getTenantBySlug(slug);
  }

  /** Published sermon archive for the public website. */
  @Public()
  @Get('tenant/:slug/sermons')
  async sermons(@Param('slug', new ZodValidationPipe(slugField)) slug: string) {
    return this.tenantService.listPublicSermons(slug);
  }

  /** Upcoming public events for the public website. */
  @Public()
  @Get('tenant/:slug/events')
  async events(@Param('slug', new ZodValidationPipe(slugField)) slug: string) {
    return this.tenantService.listPublicEvents(slug);
  }

  /** Active ministries for the public website. */
  @Public()
  @Get('tenant/:slug/ministries')
  async ministries(@Param('slug', new ZodValidationPipe(slugField)) slug: string) {
    return this.intakeService.listPublicMinistries(slug);
  }

  /**
   * Public visitor registration form. Rate limited per IP; the target church
   * is resolved server-side from its slug (active tenants only).
   */
  @Public()
  @Post('tenant/:slug/visitor-registration')
  @HttpCode(HttpStatus.CREATED)
  async registerVisitor(
    @Param('slug', new ZodValidationPipe(slugField)) slug: string,
    @Body(new ZodValidationPipe(visitorRegistrationSchema)) body: Record<string, unknown>,
    @Req() req: Request,
  ) {
    const limit = await this.rateLimit.consume({
      key: `public-intake:visitor:${clientIpOf(req)}`,
      limit: 5,
      windowMs: 10 * 60 * 1000,
    });
    if (!limit.allowed) {
      throw rateLimited();
    }
    return this.intakeService.registerVisitor(slug, body as never);
  }

  /**
   * Public prayer request form. Submissions are visible to the pastoral team
   * only; anonymous by default. Rate limited per IP.
   */
  @Public()
  @Post('tenant/:slug/prayer-requests')
  @HttpCode(HttpStatus.CREATED)
  async submitPrayerRequest(
    @Param('slug', new ZodValidationPipe(slugField)) slug: string,
    @Body(new ZodValidationPipe(prayerRequestSchema)) body: Record<string, unknown>,
    @Req() req: Request,
  ) {
    const limit = await this.rateLimit.consume({
      key: `public-intake:prayer:${clientIpOf(req)}`,
      limit: 5,
      windowMs: 10 * 60 * 1000,
    });
    if (!limit.allowed) {
      throw rateLimited();
    }
    return this.intakeService.submitPrayerRequest(slug, body as never);
  }
}

/** 429 in the shared error envelope (see AllExceptionsFilter). */
function rateLimited(): HttpException {
  return new HttpException(
    { code: 'RATE_LIMITED', message: 'Too many submissions. Please try again later.' },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}
