import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import type { Db } from '@church-connect/database';
import { DB } from '../../common/tokens';
import { Public } from '../../common/auth.decorators';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Public()
  @Get()
  async health(): Promise<{ status: string; database: string; time: string }> {
    let database = 'up';
    try {
      await this.db.execute(sql`SELECT 1`);
    } catch {
      database = 'down';
    }
    return {
      status: database === 'up' ? 'ok' : 'degraded',
      database,
      time: new Date().toISOString(),
    };
  }
}
