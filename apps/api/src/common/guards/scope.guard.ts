import { Inject, type CanActivate, type ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import {
  type Db,
  permissions as permissionsTable,
  rolePermissions,
  runWithContext,
  tenantMemberships,
  tenants,
  userRoles,
} from '@church-connect/database';
import {
  type AuthenticatedRequest,
  type RouteScope,
  BRANCH_SCOPED_KEY,
  ROUTE_SCOPE_KEY,
} from '../auth.decorators';
import { DB } from '../tokens';
import { MFA_SENSITIVE_PERMISSIONS } from '../mfa-sensitive';

/**
 * Global scope guard — the multi-tenant authorization heart of the API.
 *
 *  * Tenant scope (default): the tenant id comes from the signed JWT claim
 *    (issued only after the server verified a membership), and membership is
 *    re-verified against the database on EVERY request. A client-supplied
 *    tenant id is never trusted.
 *
 *  * Platform scope: requires the platform-staff flag plus a platform role;
 *    the resulting context carries platform permissions only — the platform
 *    operator never receives tenant-data permissions.
 *
 *  * Self scope: authenticated user without tenant context.
 */
@Injectable()
export class ScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const scope =
      this.reflector.getAllAndOverride<RouteScope | undefined>(ROUTE_SCOPE_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'tenant';

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) return true; // public route (no @Public but auth passed anyway is impossible)

    if (scope === 'self') {
      request.requestContext = { userId: user.id, permissions: new Set() };
      return true;
    }

    if (scope === 'platform') {
      if (!user.isPlatformUser) {
        throw new ForbiddenException('Platform staff access required.');
      }
      const permissionSet = await this.loadPlatformPermissions(user.id);
      if (permissionSet.size === 0) {
        throw new ForbiddenException('No platform role assigned to this account.');
      }
      if (process.env.NODE_ENV === 'production' && !user.mfaVerified) {
        throw new ForbiddenException({
          code: 'MFA_ENROLLMENT_REQUIRED',
          message: 'Platform accounts must enable multi-factor authentication and sign in again.',
        });
      }
      request.requestContext = { userId: user.id, platform: true, permissions: permissionSet };
      return true;
    }

    // Tenant scope.
    const tenantId = request.ccTenantClaim;
    if (!tenantId) {
      throw new ForbiddenException({
        code: 'NO_ACTIVE_TENANT',
        message: 'No church selected for this session.',
      });
    }

    const verified = await runWithContext(this.db, { userId: user.id }, async (tx) => {
      const membership = await tx
        .select({ status: tenantMemberships.status, tenantStatus: tenants.status })
        .from(tenantMemberships)
        .innerJoin(tenants, eq(tenants.id, tenantMemberships.tenantId))
        .where(
          and(eq(tenantMemberships.userId, user.id), eq(tenantMemberships.tenantId, tenantId)),
        )
        .limit(1);
      return membership[0] ?? null;
    });

    if (!verified || verified.status !== 'active' || verified.tenantStatus !== 'active') {
      throw new ForbiddenException({
        code: 'NO_ACTIVE_TENANT',
        message: 'Your membership for this church is not active.',
      });
    }

    const permissions = await this.loadTenantPermissions(user.id, tenantId);
    // H5 (audit 1): a role granted on a BRANCH (user_roles.branch_id)
    // scopes the actor to that branch. The guard surfaces it; the branch-
    // aware listings below enforce it.
    const branchRows = await runWithContext(this.db, { userId: user.id, tenantId }, async (tx) =>
      tx
        .select({ branchId: userRoles.branchId })
        .from(userRoles)
        .where(and(eq(userRoles.tenantId, tenantId), eq(userRoles.userId, user.id), isNotNull(userRoles.branchId))),
    );
    const branchIds = [...new Set(branchRows.map((row) => row.branchId).filter((id): id is string => Boolean(id)))];
    if (branchIds.length > 1) {
      throw new ForbiddenException('This account has roles scoped to multiple branches; ask an owner to consolidate its branch access.');
    }
    const branchId = branchIds[0];
    if (branchId) {
      const branchScopedRoute = this.reflector.getAllAndOverride<boolean>(BRANCH_SCOPED_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (!branchScopedRoute) {
        throw new ForbiddenException('This route does not enforce your branch scope.');
      }
    }
    request.requestContext = {
      userId: user.id,
      tenantId,
      permissions,
      ...(branchId ? { branchId } : {}),
    };

    // Audit round 4, N10: in production, accounts holding sensitive
    // permissions must have completed MFA before their tenant-scoped calls
    // are served. This runs at request time against the ALREADY-LOADED
    // permission set (RLS context intact) — unlike the old login-time
    // check, which read user_roles outside any context (RLS returned
    // nothing, so it never fired) and would have locked privileged users
    // out of enrollment. Login, /me and the self-scoped MFA routes still
    // work, so the user can enroll and immediately continue.
    if (
      process.env.NODE_ENV === 'production' &&
      !user.mfaVerified &&
      [...permissions].some((key) => MFA_SENSITIVE_PERMISSIONS.has(key))
    ) {
      throw new ForbiddenException({
        code: 'MFA_ENROLLMENT_REQUIRED',
        message:
          'This account has financial, pastoral or administrative permissions. Enable multi-factor authentication (Settings → Security) before using church data.',
      });
    }
    return true;
  }

  private async loadTenantPermissions(userId: string, tenantId: string): Promise<Set<string>> {
    const rows = await runWithContext(this.db, { userId, tenantId }, async (tx) =>
      tx
        .selectDistinct({ key: permissionsTable.key })
        .from(userRoles)
        .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
        .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissions.permissionId))
        .where(and(eq(userRoles.userId, userId), eq(userRoles.tenantId, tenantId))),
    );
    return new Set(rows.map((r) => r.key));
  }

  private async loadPlatformPermissions(userId: string): Promise<Set<string>> {
    const rows = await runWithContext(this.db, { userId }, async (tx) =>
      tx
        .selectDistinct({ key: permissionsTable.key })
        .from(userRoles)
        .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
        .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissions.permissionId))
        .where(and(eq(userRoles.userId, userId), isNull(userRoles.tenantId))),
    );
    return new Set(rows.map((r) => r.key));
  }
}
