import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { and, eq, sql } from 'drizzle-orm';
import { jobs, type Db } from '@church-connect/database';
import { RateLimitService } from '../../common/rate-limit.service';
import { MetricsService } from '../../common/metrics.service';
import { Public } from '../../common/auth.decorators';
import { DB } from '../../common/tokens';

/**
 * Prometheus scrape endpoint (audit round 3, M6). Exposes exactly the
 * metrics the shipped alert rules reference. Restrict /v1/metrics at the
 * ingress to the Prometheus scraper in production (no secrets in here, but
 * no reason to publish it either).
 */
@ApiTags('ops')
@Public()
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly rateLimit: RateLimitService,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get()
  async scrape(): Promise<string> {
    // Queued jobs gauge (JobQueueBacklog alert). Best-effort: the scrape
    // never fails because a query did.
    let jobsQueued = 0;
    try {
      const rows = await this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(jobs)
        .where(and(eq(jobs.status, 'queued')));
      jobsQueued = rows[0]?.count ?? 0;
    } catch {
      jobsQueued = 0;
    }
    return this.metrics.render({
      jobsQueued,
      rateLimitDegraded: this.rateLimit.isDegraded(),
    });
  }
}
