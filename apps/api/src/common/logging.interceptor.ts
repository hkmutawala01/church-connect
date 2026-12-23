import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { type Observable, tap } from 'rxjs';
import { MetricsService } from './metrics.service';

/** Structured request logging (method, path, status, duration). */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('http');

  constructor(private readonly metrics?: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const start = Date.now();

    return next.handle().pipe(
      tap({
        next: () => {
          const duration = Date.now() - start;
          // Prometheus counters (audit round 3, M6) — every non-health
          // request lands in http_requests_total by status class.
          const statusClass = `${Math.floor(res.statusCode / 100)}xx`;
          this.metrics?.recordRequest(req.method, statusClass, duration);
          if (req.path === '/v1/health') return;
          this.logger.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
        },
      }),
    );
  }
}
