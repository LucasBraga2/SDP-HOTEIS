import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config';
import { logger } from './logger';
import { register, httpRequestDuration, httpRequestsTotal } from './metrics';
import { connectRabbitMQ, closeRabbitMQ } from './rabbitmq';
import { closePool } from './database';
import paymentRoutes from './routes/payment.routes';

const app = express();

// Middleware
app.use(cors());
app.use(helmet());
app.use(express.json());

// Request metrics middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = (Date.now() - start) / 1000;
    const route = req.route?.path || req.path;
    httpRequestDuration.observe(
      { method: req.method, route, status_code: res.statusCode },
      duration
    );
    httpRequestsTotal.inc({
      method: req.method,
      route,
      status_code: res.statusCode,
    });
  });
  next();
});

// Routes
app.use('/payments', paymentRoutes);

// Metrics endpoint
app.get('/metrics', async (_req, res) => {
  try {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (error) {
    res.status(500).end();
  }
});

// Graceful shutdown
async function shutdown(signal: string): Promise<void> {
  logger.info(`Received ${signal}. Starting graceful shutdown...`);

  try {
    await closeRabbitMQ();
    await closePool();
    logger.info('Graceful shutdown completed');
    process.exit(0);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    logger.error('Error during graceful shutdown', { error: errMsg });
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Start server
async function start(): Promise<void> {
  try {
    await connectRabbitMQ();

    app.listen(config.port, () => {
      logger.info(`Payment service running on port ${config.port}`);
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    logger.error('Failed to start payment service', { error: errMsg });
    process.exit(1);
  }
}

start();

export { app };
