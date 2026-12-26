import { HttpException, HttpStatus } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '@church-connect/database';
import { users } from '@church-connect/database';
import type { AuditService } from './audit.service';

export const ACCOUNT_LOCKOUT_THRESHOLD = 5;
export const ACCOUNT_LOCKOUT_MINUTES = 15;

export function lockedResponse(lockedUntil: Date): HttpException {
  const minutes = Math.ceil((lockedUntil.getTime() - Date.now()) / 60000);
  return new HttpException(
    {
      code: 'ACCOUNT_LOCKED',
      message: `Too many failed sign-in attempts. This account is locked for ${minutes} more minute${minutes === 1 ? '' : 's'}.`,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

/** Count a failed password attempt; locks the account at the threshold. */
export async function countFailedLogin(db: Db, audit: AuditService, userId: string): Promise<void> {
  await db
    .update(users)
    .set({
      failedLoginCount: sql`${users.failedLoginCount} + 1`,
    })
    .where(eq(users.id, userId));

  const locked = await db
    .update(users)
    .set({
      lockedUntil: new Date(Date.now() + ACCOUNT_LOCKOUT_MINUTES * 60 * 1000),
    })
    .where(and(eq(users.id, userId), sql`${users.failedLoginCount} >= ${ACCOUNT_LOCKOUT_THRESHOLD}`))
    .returning({ id: users.id });

  if (locked.length > 0) {
    await audit.record({
      action: 'auth.account_locked',
      actorId: userId,
      resourceType: 'user',
      resourceId: userId,
      metadata: { minutes: ACCOUNT_LOCKOUT_MINUTES, reason: 'failed_passwords' },
    });
  }
}

export async function clearFailedLogins(db: Db, userId: string): Promise<void> {
  await db
    .update(users)
    .set({ failedLoginCount: 0, lockedUntil: null })
    .where(eq(users.id, userId));
}
