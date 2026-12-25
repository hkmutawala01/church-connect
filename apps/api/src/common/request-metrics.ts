import type { Request } from 'express';

const METRICS_RECORDED = Symbol('church-connect.metrics-recorded');
type RequestWithMetrics = Request & { [METRICS_RECORDED]?: boolean };

/** Mark requests counted by the exception filter so the finish hook skips them. */
export function markRequestMetricsRecorded(request: Request): boolean {
  const tracked = request as RequestWithMetrics;
  if (tracked[METRICS_RECORDED]) return false;
  tracked[METRICS_RECORDED] = true;
  return true;
}
