import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config';
import { logger } from './logger';
import { register } from './metrics';
import { getPool, closePool } from './database';
import { connectAndConsume, closeRabbitMQ } from './rabbitmq';

const app = express();

app.use(cors());
app.use(helmet());
app.use(express.json());

// Health check endpoint
app.get('/health', async (_req, res) => {
  try {
    const pool = getPool();
    await pool.query('SELECT 1');
    res.json({ status: 'healthy', service: 'notification-service', timestamp: new Date().toISOString() });
  } catch (error) {
    res.status(503).json({ status: 'unhealthy', error: (error as Error).message });
  }
});

// Prometheus metrics endpoint
app.get('/metrics', async (_req, res) => {
  try {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (error) {
    res.status(500).end();
  }
});

async function start(): Promise<void> {
  try {
    // Test database connection
    const pool = getPool();
    await pool.query('SELECT 1');
    logger.info('Database connection verified');

    // Start RabbitMQ consumer
    await connectAndConsume();
    logger.info('RabbitMQ consumer started');

    // Start HTTP server
    const server = app.listen(config.port, () => {
      logger.info(`Notification service running on port ${config.port}`);
    });

    // Graceful shutdown
    const shutdown = async (signal: string) => {
      logger.info(`Received ${signal}, shutting down gracefully...`);
      server.close(async () => {
        await closeRabbitMQ();
        await closePool();
        logger.info('Notification service stopped');
        process.exit(0);
      });

      // Force exit after 10 seconds
      setTimeout(() => {
        logger.error('Forced shutdown after timeout');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (error) {
    logger.error('Failed to start notification service', { error: (error as Error).message });
    process.exit(1);
  }
}

start();

export { app };
