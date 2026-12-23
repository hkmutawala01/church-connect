import { Inject, Injectable } from '@nestjs/common';
import { type Db, auditLogs } from '@church-connect/database';
import { DB } from './tokens';

export interface AuditEntry {
  action: string;
  tenantId?: string | null;
  actorId?: string | null;
  actorEmail?: string | null;
  resourceType?: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
  ip?: string;
}

/**
 * Append-only audit trail. The audit table allows INSERT from any
 * application context but never UPDATE/DELETE — history is immutable.
 */
@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async record(entry: AuditEntry): Promise<void> {
    await this.db.insert(auditLogs).values({
      action: entry.action,
      tenantId: entry.tenantId ?? null,
      actorId: entry.actorId ?? null,
      actorEmail: entry.actorEmail ?? null,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      metadata: entry.metadata ?? {},
      ip: entry.ip,
    });
  }
}
