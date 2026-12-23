import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  type AuthenticatedRequest,
  REQUIRED_PERMISSIONS_KEY,
} from '../auth.decorators';

/**
 * Permission guard — enforces the @RequirePermissions(...) metadata against
 * the permission set resolved by the scope guard (tenant roles or platform
 * role). All listed permissions are required (AND semantics).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const granted = request.requestContext?.permissions;
    if (!granted) {
      throw new ForbiddenException('No permission context for this route.');
    }
    const missing = required.filter((permission) => !granted.has(permission));
    if (missing.length > 0) {
      throw new ForbiddenException({
        code: 'MISSING_PERMISSION',
        message: `This action requires: ${missing.join(', ')}`,
        details: { missing },
      });
    }
    return true;
  }
}
