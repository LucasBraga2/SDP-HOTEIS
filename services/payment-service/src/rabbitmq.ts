import amqplib from 'amqplib';
import { config } from './config';
import { logger } from './logger';
import { EXCHANGE_NAME } from '@shared/constants';

let connection: any = null;
let channel: any = null;
let reconnecting = false;

const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 3000;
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

export async function connectRabbitMQ(): Promise<void> {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      logger.info(`Connecting to RabbitMQ (attempt ${attempt}/${MAX_RETRIES})...`);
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

      logger.info('Connected to RabbitMQ successfully');
      return;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      logger.error(`Failed to connect to RabbitMQ (attempt ${attempt}/${MAX_RETRIES})`, {
        error: errMsg,
      });

      if (attempt < MAX_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      } else {
        throw new Error(`Failed to connect to RabbitMQ after ${MAX_RETRIES} attempts: ${errMsg}`);
      }
    }
  }
}

export async function publishEvent(routingKey: string, event: object): Promise<void> {
  if (!channel) {
    throw new Error('RabbitMQ channel is not available');
  }

  const message = Buffer.from(JSON.stringify(event));
  channel.publish(EXCHANGE_NAME, routingKey, message, {
    persistent: true,
    contentType: 'application/json',
  });

  logger.info('Event published to RabbitMQ', { routingKey, event });
}

export async function closeRabbitMQ(): Promise<void> {
  try {
    if (channel) {
      await channel.close();
      logger.info('RabbitMQ channel closed');
    }
    if (connection) {
      await connection.close();
      logger.info('RabbitMQ connection closed');
    }
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    logger.error('Error closing RabbitMQ connection', { error: errMsg });
  } finally {
    channel = null;
    connection = null;
  }
}

export function getChannel(): any {
  return channel;
}
