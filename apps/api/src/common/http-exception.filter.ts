import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ZodError } from 'zod';

interface PgError {
  code?: string;
  detail?: string;
  constraint?: string;
}

/**
 * Every error leaves the API as `{ error: { code, message, details? } }`.
 * Database constraint violations map to stable codes so clients can react
 * (e.g. 23505 → EMAIL_ALREADY_IN_USE where the constraint is on email).
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('api');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (exception instanceof ZodError) {
      response.status(HttpStatus.BAD_REQUEST).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: exception.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const payload =
        typeof body === 'string'
          ? { code: codeForStatus(status), message: body }
          : ((body ?? {}) as { code?: string; message?: string; details?: unknown });
      response.status(status).json({
        error: {
          code: payload.code ?? codeForStatus(status),
          message: payload.message ?? exception.message,
          ...(payload.details ? { details: payload.details } : {}),
        },
      });
      return;
    }

    const pg = exception as PgError;
    if (pg?.code === '23505') {
      const constraint = pg.constraint ?? '';
      response.status(HttpStatus.CONFLICT).json({
        error: {
          code: constraint.includes('email') ? 'EMAIL_ALREADY_IN_USE' : 'DUPLICATE',
          message: 'A record with these details already exists.',
        },
      });
      return;
    }
    if (pg?.code === '42501') {
      response.status(HttpStatus.FORBIDDEN).json({
        error: {
          code: 'ROW_LEVEL_SECURITY',
          message: 'This operation is not permitted for your access scope.',
        },
      });
      return;
    }
    if (pg?.code === '23503') {
      response.status(HttpStatus.CONFLICT).json({
        error: {
          code: 'INVALID_REFERENCE',
          message: 'A referenced record does not exist or belongs to another church.',
        },
      });
      return;
    }

    this.logger.error(
      `Unhandled error: ${exception instanceof Error ? exception.stack : String(exception)}`,
    );
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: { code: 'INTERNAL', message: 'An unexpected error occurred.' },
    });
  }
}

function codeForStatus(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return 'VALIDATION_ERROR';
    case HttpStatus.UNAUTHORIZED:
      return 'UNAUTHENTICATED';
    case HttpStatus.FORBIDDEN:
      return 'FORBIDDEN';
    case HttpStatus.NOT_FOUND:
      return 'NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'CONFLICT';
    default:
      return 'ERROR';
  }
}
