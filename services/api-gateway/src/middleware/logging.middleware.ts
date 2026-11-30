import { Request, Response, NextFunction } from 'express';
import { logger } from '../logger';
import { httpRequestDuration, httpRequestCounter } from '../metrics';

export function loggingMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const start = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - start;
    const route = req.route?.path || req.path;

    logger.info('HTTP Request', {
      method: req.method,
      url: req.originalUrl,
      status: res.statusCode,
      duration: `${duration}ms`,
      ip: req.ip,
    });

    httpRequestDuration
      .labels(req.method, route, String(res.statusCode))
      .observe(duration / 1000);

    httpRequestCounter
      .labels(req.method, route, String(res.statusCode))
      .inc();
  });

  next();
}
