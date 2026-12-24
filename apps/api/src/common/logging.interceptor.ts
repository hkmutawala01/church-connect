import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { type Observable, tap } from 'rxjs';
import { MetricsService } from './metrics.service';

/**
 * Structured request logging (method, path, status, duration) + Prometheus
 * instrumentation.
 *
 * Audit round 4 (monitoring): counters are recorded on the response
 * 'finish' event so FAILED requests (4xx/5xx thrown by guards, filters and
 * crashed handlers) are counted too — the previous tap-only version never
 * saw them, which made the error-ratio alert impossible to satisfy. The
 * duration buckets are cumulative (a request is counted in EVERY bucket
 * it fits), which is what Prometheus histograms require.
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('http');

  constructor(private readonly metrics?: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const start = Date.now();

    // Every request counts exactly once, success or failure, with its FINAL
    // status code.
    res.on('finish', () => {
      const duration = Date.now() - start;
      this.metrics?.recordRequest(req.method, res.statusCode, duration);
      if (req.path === '/v1/health' || req.path === '/v1/metrics') return;
      this.logger.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
    });

    return next.handle().pipe(
      tap({
        next: () => undefined,
      }),
    );
  }
}
