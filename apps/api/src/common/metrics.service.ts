import { Injectable, Logger } from '@nestjs/common';

/**
 * Application metrics (audit round 3, M6) — a dependency-free Prometheus
 * text exposition. The API previously exposed NO /metrics endpoint while
 * Prometheus scraped port 9464 and alert rules referenced metrics that
 * never existed; the alerts could not fire. This service provides exactly
 * the metrics the shipped alert rules reference, plus standard process
 * gauges. Scraped at GET /v1/metrics on the API port itself.
 */
@Injectable()
export class MetricsService {
  private readonly logger = new Logger('Metrics');

  /** http_requests_total{status="2xx|3xx|4xx|5xx",method} */
  private readonly requests = new Map<string, number>();
  /** http_request_duration_milliseconds bucket counts (50/100/250/500/1000/2500/5000/+Inf). */
  private readonly buckets = [50, 100, 250, 500, 1000, 2500, 5000];
  private readonly durations = new Map<string, number>();
  private readonly startedAt = Date.now();

  /**
   * Record one finished request. `status` is the FINAL HTTP status code
   * (e.g. 403), bucketed by class for the counters. Duration buckets are
   * CUMULATIVE: a request is counted in every bucket it fits — that is the
   * Prometheus histogram contract (audit round 4).
   */
  recordRequest(method: string, status: number, durationMs: number): void {
    const statusClass = `${Math.floor(status / 100)}xx`;
    const key = `${method}|${statusClass}`;
    this.requests.set(key, (this.requests.get(key) ?? 0) + 1);
    let counted = 0;
    for (const bound of this.buckets) {
      if (durationMs <= bound) {
        this.durations.set(`le${bound}`, (this.durations.get(`le${bound}`) ?? 0) + 1);
        counted += 1;
      }
    }
    if (counted === 0) this.durations.set('leInf', (this.durations.get('leInf') ?? 0) + 1);
    else this.durations.set('leInf', (this.durations.get('leInf') ?? 0) + 1);
  }

  /** Promises the text/plain; version=0.0.4 exposition format. */
  render(input: { jobsQueued: number; rateLimitDegraded: boolean }): string {
    const lines: string[] = [];
    const mem = process.memoryUsage();

    lines.push('# HELP http_requests_total Total HTTP requests handled.');
    lines.push('# TYPE http_requests_total counter');
    for (const [key, count] of [...this.requests.entries()].sort()) {
      const [method, statusClass] = key.split('|');
      lines.push(`http_requests_total{method="${method}",status="${statusClass}"} ${count}`);
    }
    if (this.requests.size === 0) {
      lines.push('http_requests_total{method="GET",status="2xx"} 0');
    }

    lines.push('# HELP http_request_duration_milliseconds Request durations (cumulative buckets).');
    lines.push('# TYPE http_request_duration_milliseconds histogram');
    for (const bound of this.buckets) {
      lines.push(`http_request_duration_milliseconds_bucket{le="${bound}"} ${this.durations.get(`le${bound}`) ?? 0}`);
    }
    lines.push(`http_request_duration_milliseconds_bucket{le="+Inf"} ${this.durations.get('leInf') ?? 0}`);

    lines.push('# HELP church_connect_jobs_queued Background jobs waiting to run.');
    lines.push('# TYPE church_connect_jobs_queued gauge');
    lines.push(`church_connect_jobs_queued ${input.jobsQueued}`);

    lines.push('# HELP church_connect_rate_limit_degraded 1 while the shared rate-limit store is failing.');
    lines.push('# TYPE church_connect_rate_limit_degraded gauge');
    lines.push(`church_connect_rate_limit_degraded ${input.rateLimitDegraded ? 1 : 0}`);

    lines.push('# HELP church_connect_uptime_seconds Process uptime in seconds.');
    lines.push('# TYPE church_connect_uptime_seconds gauge');
    lines.push(`church_connect_uptime_seconds ${Math.round((Date.now() - this.startedAt) / 1000)}`);

    lines.push('# HELP process_resident_memory_bytes Resident memory size.');
    lines.push('# TYPE process_resident_memory_bytes gauge');
    lines.push(`process_resident_memory_bytes ${mem.rss}`);

    return `${lines.join('\n')}\n`;
  }
}
