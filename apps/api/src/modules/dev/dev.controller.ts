import { Controller, Get, Inject, NotFoundException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { eq } from 'drizzle-orm';
import {
  type Db,
  roles,
  runWithContext,
  tenants,
  userProfiles,
  userRoles,
  users,
} from '@church-connect/database';
import { Public } from '../../common/auth.decorators';
import { DB, APP_CONFIG } from '../../common/tokens';
import type { AppConfig } from '@church-connect/config';

/**
 * Demo-account directory — available ONLY when DEMO_MODE=true, so the demo
 * login page can offer guided sign-in. Never active in production (enforced
 * by the config loader).
 */
@ApiTags('dev')
@Controller('dev')
export class DevController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Get('demo-accounts')
  async demoAccounts() {
    if (!this.config.DEMO_MODE) throw new NotFoundException();

    const demoUsers = await this.db
      .select({
        id: users.id,
        email: users.email,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        isPlatformUser: users.isPlatformUser,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.isDemo, true));

    // Resolve each account's roles under that user's own context — the
    // permission engine is identity-scoped by design, even here.
    const items = await Promise.all(
      demoUsers.map(async (user) => {
        const roleRows = await runWithContext(this.db, { userId: user.id }, async (tx) =>
          tx
            .select({ roleName: roles.name, roleKey: roles.key, tenantName: tenants.name })
            .from(userRoles)
            .innerJoin(roles, eq(roles.id, userRoles.roleId))
            .leftJoin(tenants, eq(tenants.id, userRoles.tenantId))
            .where(eq(userRoles.userId, user.id)),
        );
        return {
          email: user.email,
          name: [user.firstName, user.lastName].filter(Boolean).join(' '),
          isPlatformUser: user.isPlatformUser,
          roles: roleRows.map((r) => ({
            name: r.roleName,
            key: r.roleKey,
            tenant: r.tenantName,
          })),
        };
      }),
    );
    return { items };
  }
}
