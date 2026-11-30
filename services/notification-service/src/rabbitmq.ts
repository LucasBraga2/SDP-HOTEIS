import amqplib from 'amqplib';
import { config } from './config';
import { logger } from './logger';
import { EXCHANGE_NAME, ROUTING_KEYS } from '@shared/constants';
import { BookingEvent, PaymentEvent } from '@shared/types';
import { handlePaymentConfirmed, handlePaymentFailed } from './handlers/payment.handler';
import { handleBookingCreated, handleBookingCheckin, handleBookingCheckout } from './handlers/booking.handler';

const QUEUE_NAME = 'notification-service';

let connection: any = null;
let channel: any = null;

export async function connectAndConsume(): Promise<void> {
  connection = await amqplib.connect(config.rabbitmq.url);
  channel = await connection.createChannel();

  // Assert the topic exchange
  await channel.assertExchange(EXCHANGE_NAME, 'topic', { durable: true });

  // Assert our service queue
  const q = await channel.assertQueue(QUEUE_NAME, { durable: true });

  // Bind to all relevant routing keys
  const bindingKeys = [
    ROUTING_KEYS.BOOKING_CREATED,
    ROUTING_KEYS.BOOKING_CHECKIN,
    ROUTING_KEYS.BOOKING_CHECKOUT,
    ROUTING_KEYS.PAYMENT_CONFIRMED,
    ROUTING_KEYS.PAYMENT_FAILED,
  ];

  for (const key of bindingKeys) {
    await channel.bindQueue(q.queue, EXCHANGE_NAME, key);
    logger.info(`Bound queue ${QUEUE_NAME} to ${EXCHANGE_NAME} with key: ${key}`);
  }

  // Prefetch 1 message at a time for fair dispatch
  await channel.prefetch(1);

  // Start consuming
  await channel.consume(q.queue, async (msg: any) => {
    if (!msg) return;

    try {
      const content = JSON.parse(msg.content.toString());
      const routingKey = msg.fields.routingKey;

      logger.debug('Received message', { routingKey, content });

      switch (routingKey) {
        case ROUTING_KEYS.PAYMENT_CONFIRMED:
          await handlePaymentConfirmed(content as PaymentEvent);
          break;
        case ROUTING_KEYS.PAYMENT_FAILED:
          await handlePaymentFailed(content as PaymentEvent);
          break;
        case ROUTING_KEYS.BOOKING_CREATED:
          await handleBookingCreated(content as BookingEvent);
          break;
        case ROUTING_KEYS.BOOKING_CHECKIN:
          await handleBookingCheckin(content as BookingEvent);
          break;
        case ROUTING_KEYS.BOOKING_CHECKOUT:
          await handleBookingCheckout(content as BookingEvent);
          break;
        default:
          logger.warn(`Unhandled routing key: ${routingKey}`);
      }

      channel!.ack(msg);
    } catch (error) {
      logger.error('Error processing message', {
        error: (error as Error).message,
        routingKey: msg.fields.routingKey,
      });
      // Nack and don't requeue to avoid infinite loops on bad messages
      channel!.nack(msg, false, false);
    }
  });

  logger.info(`Consumer started on queue: ${QUEUE_NAME}`);

  connection.on('error', (err: Error) => {
    logger.error('RabbitMQ connection error', { error: err.message });
  });

  connection.on('close', () => {
    logger.warn('RabbitMQ connection closed, scheduling reconnect');
    channel = null;
    connection = null;
    // Auto-reconnect after a delay
    setTimeout(async () => {
      logger.info('RabbitMQ consumer attempting reconnect...');
      for (let attempt = 1; ; attempt++) {
        try {
          await connectAndConsume();
          logger.info('RabbitMQ consumer reconnected successfully');
          return;
        } catch {
          logger.warn(`RabbitMQ consumer reconnect attempt ${attempt} failed, retrying in 5s...`);
          await new Promise((resolve) => setTimeout(resolve, 5000));
        }
      }
    }, 5000);
  });
}

export async function closeRabbitMQ(): Promise<void> {
  if (channel) {
    await channel.close();
    channel = null;
  }
  if (connection) {
    await connection.close();
    connection = null;
  }
  logger.info('RabbitMQ connection closed');
}
