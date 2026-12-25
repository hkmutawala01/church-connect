import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import type { MetricsService } from './metrics.service';
import { markRequestMetricsRecorded } from './request-metrics';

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

  /**
   * Guard refusals happen before the interceptor runs. Count each rejected
   * request here and mark it so the interceptor's finish hook cannot count
   * controller/pipeline errors a second time.
   */
  constructor(private readonly metrics?: MetricsService) {}

  private count(method: string | undefined, status: number): void {
    this.metrics?.recordRequest(method ?? 'UNKNOWN', status, 0);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    // Controller exceptions also trigger the response finish hook. Mark this
    // response here so the same rejected request is not counted twice.
    const shouldCount = this.metrics ? markRequestMetricsRecorded(request) : false;

    if (exception instanceof ZodError) {
      if (shouldCount) this.count(request.method, HttpStatus.BAD_REQUEST);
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
      if (shouldCount) this.count(request.method, status);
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
      if (shouldCount) this.count(request.method, HttpStatus.CONFLICT);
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
      if (shouldCount) this.count(request.method, HttpStatus.FORBIDDEN);
      response.status(HttpStatus.FORBIDDEN).json({
        error: {
          code: 'ROW_LEVEL_SECURITY',
          message: 'This operation is not permitted for your access scope.',
        },
      });
      return;
    }
    if (pg?.code === '23503') {
      if (shouldCount) this.count(request.method, HttpStatus.CONFLICT);
      response.status(HttpStatus.CONFLICT).json({
        error: {
          code: 'INVALID_REFERENCE',
          message: 'A referenced record does not exist or belongs to another church.',
        },
      });
      return;
    }

    if (shouldCount) this.count(request.method, HttpStatus.INTERNAL_SERVER_ERROR);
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
