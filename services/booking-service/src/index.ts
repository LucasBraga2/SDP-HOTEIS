import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config';
import { logger } from './logger';
import { getPool, closePool } from './database';
import { getRedis, closeRedis } from './redis';
import { connectRabbitMQ, closeRabbitMQ } from './rabbitmq';
import { metricsMiddleware, register } from './metrics';
import bookingRoutes from './routes/booking.routes';

const app = express();

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(metricsMiddleware);

// Routes
app.use('/bookings', bookingRoutes);

// Metrics endpoint
app.get('/metrics', async (_req, res) => {
  try {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (err) {
    res.status(500).end();
  }
});

// Startup
async function start(): Promise<void> {
  try {
    // Test database connection
    const pool = getPool();
    await pool.query('SELECT 1');
    logger.info('Database connection verified');

    // Connect Redis
    const redis = getRedis();
    await redis.connect();
    logger.info('Redis connection verified');

    // Connect RabbitMQ
    await connectRabbitMQ();
    logger.info('RabbitMQ connection verified');

    app.listen(config.port, () => {
      logger.info(`Booking service running on port ${config.port}`);
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Failed to start booking service', { error: message });
    process.exit(1);
  }
}

// Graceful shutdown
async function shutdown(signal: string): Promise<void> {
  logger.info(`Received ${signal}, shutting down gracefully...`);

  try {
    await closeRabbitMQ();
    await closeRedis();
    await closePool();
    logger.info('All connections closed, exiting');
    process.exit(0);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Error during shutdown', { error: message });
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start();

export { app };
