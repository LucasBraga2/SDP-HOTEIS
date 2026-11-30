import { Router, Request, Response, NextFunction } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { config } from '../config';
import { logger } from '../logger';
import { getCircuitBreaker, getAllCircuitBreakerStats } from '../circuit-breaker';
import http from 'http';

const router = Router();

// Retry config
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 200;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function circuitBreakerMiddleware(serviceName: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const cb = getCircuitBreaker(serviceName);
    if (!cb.isRequestAllowed()) {
      logger.warn(`Circuit breaker OPEN — rejecting request to ${serviceName}`, {
        method: req.method,
        url: req.url,
      });
      return res.status(503).json({
        error: `Service ${serviceName} is temporarily unavailable (circuit breaker open).`,
      });
    }
    next();
  };
}

function createProxy(target: string, serviceName: string) {
  return createProxyMiddleware({
    target,
    changeOrigin: true,
    pathRewrite: {
      '^/api': '',
    },
    onProxyReq: (proxyReq: http.ClientRequest, req: Request) => {
      logger.info(`Proxying request to ${serviceName}`, {
        method: req.method,
        url: req.url,
        target,
      });

      // Fix: re-stream the body that was consumed by express.json()
      if (req.body && Object.keys(req.body).length > 0) {
        const bodyData = JSON.stringify(req.body);
        proxyReq.setHeader('Content-Type', 'application/json');
        proxyReq.setHeader('Content-Length', Buffer.byteLength(bodyData));
        proxyReq.write(bodyData);
      }
    },
    onProxyRes: (_proxyRes: http.IncomingMessage) => {
      const cb = getCircuitBreaker(serviceName);
      const statusCode = _proxyRes.statusCode || 500;
      if (statusCode >= 500) {
        cb.recordFailure();
      } else {
        cb.recordSuccess();
      }
    },
    onError: (err: Error, req: Request, res: Response) => {
      const cb = getCircuitBreaker(serviceName);
      cb.recordFailure();

      logger.error(`Proxy error for ${serviceName}`, {
        error: err.message,
        circuit_state: cb.getState(),
      });

      if (res && 'status' in res && typeof res.status === 'function') {
        res.status(502).json({
          error: `Service ${serviceName} is unavailable.`,
        });
      }
    },
  });
}

// Circuit breaker stats endpoint (for observability)
router.get('/api/circuit-breakers', (_req: Request, res: Response) => {
  res.json(getAllCircuitBreakerStats());
});

router.use(
  '/api/auth',
  circuitBreakerMiddleware('auth-service'),
  createProxy(config.services.auth, 'auth-service')
);

router.use(
  '/api/hotels',
  circuitBreakerMiddleware('hotel-service'),
  createProxy(config.services.hotel, 'hotel-service')
);

router.use(
  '/api/bookings',
  circuitBreakerMiddleware('booking-service'),
  createProxy(config.services.booking, 'booking-service')
);

router.use(
  '/api/payments',
  circuitBreakerMiddleware('payment-service'),
  createProxy(config.services.payment, 'payment-service')
);

export { router as proxyRoutes };
