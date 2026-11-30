import { Request, Response, NextFunction } from 'express';
import { redis } from '../redis';
import { config } from '../config';
import { logger } from '../logger';

export async function rateLimitMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `ratelimit:${ip}`;

    const current = await redis.incr(key);

    if (current === 1) {
      await redis.expire(key, config.rateLimit.windowSeconds);
    }

    const remaining = Math.max(0, config.rateLimit.maxRequests - current);

    res.set('X-RateLimit-Limit', String(config.rateLimit.maxRequests));
    res.set('X-RateLimit-Remaining', String(remaining));

    if (current > config.rateLimit.maxRequests) {
      logger.warn('Rate limit exceeded', { ip, current });
      res.status(429).json({
        error: 'Too many requests. Please try again later.',
      });
      return;
    }

    next();
  } catch (err) {
    logger.error('Rate limit middleware error', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    // Fail open - allow request if Redis is unavailable
    next();
  }
}
