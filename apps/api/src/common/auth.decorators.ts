/**
 * Route metadata & request-context decorators.
 *
 * Scope model:
 *   @Public()        — no authentication (public website, health, auth routes)
 *   @SelfScope()     — authenticated user, no tenant context (login, /me)
 *   @PlatformRoute() — platform staff with platform: permissions
 *   (default)        — tenant scope: verified membership + tenant permissions
 */
import { type ExecutionContext, createParamDecorator, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

export const IS_PUBLIC_KEY = 'cc:isPublic';
export const ROUTE_SCOPE_KEY = 'cc:routeScope';
export const REQUIRED_PERMISSIONS_KEY = 'cc:requiredPermissions';
export const BRANCH_SCOPED_KEY = 'cc:branchScoped';

export type RouteScope = 'tenant' | 'platform' | 'self';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const PlatformRoute = () => SetMetadata(ROUTE_SCOPE_KEY, 'platform' as RouteScope);
export const SelfScope = () => SetMetadata(ROUTE_SCOPE_KEY, 'self' as RouteScope);
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);
/** Route opts in only when its service clamps every row to the actor's branch. */
export const BranchScoped = () => SetMetadata(BRANCH_SCOPED_KEY, true);

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  isPlatformUser: boolean;
  /** Session id (refresh-token session). */
  sessionId: string;
  /** True when the access token was issued after a completed MFA step (N10). */
  mfaVerified?: boolean;
}

export interface TenantRequestContext {
  userId: string;
  /** Present for tenant-scoped requests. */
  tenantId?: string;
  /** H5 (audit 1): present when the actor's role is bound to ONE branch —
   * branch-scoped listings only show that branch (plus unassigned rows). */
  branchId?: string;
  /** Present for platform-scoped requests. */
  platform?: boolean;
  permissions: Set<string>;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  requestContext?: TenantRequestContext;
  /** Verified tenant claim from the signed access token (never client input). */
  ccTenantClaim?: string;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) throw new Error('CurrentUser used on an unauthenticated route');
    return request.user;
  },
);

export const CurrentContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantRequestContext => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.requestContext) throw new Error('CurrentContext used on an unscoped route');
    return request.requestContext;
  },
);
