import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config';
import { logger } from './logger';
import { redis } from './redis';
import { register } from './metrics';
import { authMiddleware } from './middleware/auth.middleware';
import { rateLimitMiddleware } from './middleware/rate-limit.middleware';
import { loggingMiddleware } from './middleware/logging.middleware';
import { proxyRoutes } from './routes/proxy.routes';

const app = express();

// CORS - allow all origins for development
app.use(cors({ origin: '*', credentials: true }));

// Security headers
app.use(helmet());

// JSON body parser
app.use(express.json());

// Request logging
app.use(loggingMiddleware);

// Rate limiting
app.use(rateLimitMiddleware);

// JWT authentication
app.use(authMiddleware);

// Health check endpoint
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'api-gateway',
    timestamp: new Date().toISOString(),
  });
});

// Prometheus metrics endpoint
app.get('/metrics', async (_req, res) => {
  try {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (err) {
    res.status(500).end();
  }
});

// Proxy routes to backend services
app.use(proxyRoutes);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

let server: ReturnType<typeof app.listen>;

async function start() {
  try {
    await redis.connect();
  } catch (err) {
    logger.warn('Could not connect to Redis, rate limiting will be unavailable', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
  }

  server = app.listen(config.port, () => {
    logger.info(`API Gateway running on port ${config.port}`);
  });
}

// Graceful shutdown
function shutdown(signal: string) {
  logger.info(`Received ${signal}. Shutting down gracefully...`);

  if (server) {
    server.close(() => {
      logger.info('HTTP server closed');
      redis.disconnect();
      logger.info('Redis connection closed');
      process.exit(0);
    });
  } else {
    redis.disconnect();
    process.exit(0);
  }

  // Force shutdown after 10 seconds
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start();

export { app };
