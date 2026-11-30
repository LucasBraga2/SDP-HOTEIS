import amqplib from 'amqplib';
import { config } from './config';
import { logger } from './logger';
import { EXCHANGE_NAME } from '@shared/constants';

let connection: any = null;
let channel: any = null;
let reconnecting = false;

const RECONNECT_DELAY_MS = 5000;

async function reconnect(): Promise<void> {
  if (reconnecting) return;
  reconnecting = true;
  channel = null;
  connection = null;

  logger.warn('RabbitMQ reconnecting...');
  for (let attempt = 1; ; attempt++) {
    try {
      await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS));
      await connectRabbitMQ();
      logger.info('RabbitMQ reconnected successfully');
      reconnecting = false;
      return;
    } catch {
      logger.warn(`RabbitMQ reconnect attempt ${attempt} failed, retrying...`);
    }
  }
}

export async function connectRabbitMQ(retries = 5, delay = 3000): Promise<void> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      logger.info(`Connecting to RabbitMQ (attempt ${attempt}/${retries})...`);
      connection = await amqplib.connect(config.rabbitmq.url);
      channel = await connection.createChannel();

      await channel.assertExchange(EXCHANGE_NAME, 'topic', { durable: true });

      connection.on('error', (err: Error) => {
        logger.error('RabbitMQ connection error', { error: err.message });
      });

      connection.on('close', () => {
        logger.warn('RabbitMQ connection closed, scheduling reconnect');
        channel = null;
        connection = null;
        reconnect();
      });

      logger.info('RabbitMQ connected successfully');
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error(`RabbitMQ connection attempt ${attempt} failed`, { error: message });

      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        throw new Error(`Failed to connect to RabbitMQ after ${retries} attempts`);
      }
    }
  }
}

export async function publishEvent(routingKey: string, event: object): Promise<void> {
  if (!channel) {
    logger.error('RabbitMQ channel not available, cannot publish event');
    throw new Error('RabbitMQ channel not available');
  }

  const message = Buffer.from(JSON.stringify(event));

  channel.publish(EXCHANGE_NAME, routingKey, message, {
    persistent: true,
    contentType: 'application/json',
    timestamp: Date.now(),
  });

  logger.info('Event published to RabbitMQ', { routingKey, event });
}

export async function closeRabbitMQ(): Promise<void> {
  try {
    if (channel) {
      await channel.close();
      channel = null;
    }
    if (connection) {
      await connection.close();
      connection = null;
    }
    logger.info('RabbitMQ connection closed');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Error closing RabbitMQ connection', { error: message });
  }
}
