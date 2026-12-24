import { Inject, type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { eq } from 'drizzle-orm';
import { verifyAccessToken, ACCESS_COOKIE, type AccessTokenClaims } from '@church-connect/auth';
import { sessions, userProfiles, users } from '@church-connect/database';
import type { Db } from '@church-connect/database';
import { IS_PUBLIC_KEY, type AuthenticatedRequest } from '../auth.decorators';
import { DB } from '../tokens';

/**
 * Global authentication guard.
 *
 * Verifies the JWT (httpOnly cookie on web, bearer token on mobile) and
 * loads the user from the database — the token identifies, the database
 * authorizes (status and profile come from the source of truth).
 *
 * Audit round 3, H4: the SESSION is re-checked on every request. An access
 * token whose session was revoked (logout, refresh-token replay, staff
 * deactivation, password change) is refused immediately instead of staying
 * valid for the token's remaining lifetime (previously up to 30 minutes).
 *
 * The signed tenant claim (if any) is attached as `ccTenantClaim` for the
 * scope guard; it is never taken from client-controlled input.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractToken(request);
    if (!token) throw new UnauthorizedException('Authentication required.');

    let claims: AccessTokenClaims;
    try {
      claims = await verifyAccessToken(token, process.env.JWT_SECRET!);
    } catch {
      throw new UnauthorizedException('Invalid or expired session. Please sign in again.');
    }

    const row = await this.db
      .select({
        id: users.id,
        email: users.email,
        status: users.status,
        isPlatformUser: users.isPlatformUser,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.id, claims.sub))
      .limit(1);

    const user = row[0];
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException('Account is not active.');
    }

    // H4: the session must still be alive at the source of truth. Logout
    // revokes it; a replayed refresh token revokes it; suspended staff lose
    // their sessions — the access token dies with the session, not at JWT
    // expiry.
    if (claims.sid) {
      const [session] = await this.db
        .select({ revokedAt: sessions.revokedAt, expiresAt: sessions.expiresAt })
        .from(sessions)
        .where(eq(sessions.id, claims.sid))
        .limit(1);
      if (!session || session.revokedAt || session.expiresAt.getTime() < Date.now()) {
        throw new UnauthorizedException('Session revoked. Please sign in again.');
      }
    }

    request.user = {
      id: user.id,
      email: user.email,
      name: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email,
      isPlatformUser: user.isPlatformUser,
      sessionId: claims.sid ?? '',
      mfaVerified: claims.mfaVerified ?? false,
    };
    if (claims.tenantId) request.ccTenantClaim = claims.tenantId;
    return true;
  }
}

function extractToken(request: Request): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice('Bearer '.length);
  const cookie = (request.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
  return cookie ?? null;
}
