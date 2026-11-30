import { PaymentEvent } from '@shared/types';
import { getPool } from '../database';
import { logger } from '../logger';
import { eventsProcessedTotal } from '../metrics';

export async function handlePaymentConfirmed(event: PaymentEvent): Promise<void> {
  const pool = getPool();

  // Update booking status from 'pendente' to 'confirmada'
  await pool.query(
    `UPDATE bookings SET status = 'confirmada', updated_at = NOW() WHERE id = $1`,
    [event.booking_id],
  );

  // Insert notification log
  await pool.query(
    `INSERT INTO notifications (booking_id, event_type, payload) VALUES ($1, $2, $3)`,
    [event.booking_id, event.type, JSON.stringify(event)],
  );

  eventsProcessedTotal.inc({ event_type: 'payment.confirmed' });

  logger.info(`Booking ${event.booking_code} confirmed after payment`, {
    booking_id: event.booking_id,
    booking_code: event.booking_code,
    payment_id: event.payment_id,
    amount: event.amount,
    method: event.method,
  });
}

export async function handlePaymentFailed(event: PaymentEvent): Promise<void> {
  const pool = getPool();

  // Cancel the booking since payment failed
  await pool.query(
    `UPDATE bookings SET status = 'cancelada', updated_at = NOW() WHERE id = $1`,
    [event.booking_id],
  );

  // Insert notification log
  await pool.query(
    `INSERT INTO notifications (booking_id, event_type, payload) VALUES ($1, $2, $3)`,
    [event.booking_id, event.type, JSON.stringify(event)],
  );

  eventsProcessedTotal.inc({ event_type: 'payment.failed' });

  logger.warn(`Booking ${event.booking_code} cancelled after payment failure`, {
    booking_id: event.booking_id,
    booking_code: event.booking_code,
    payment_id: event.payment_id,
    amount: event.amount,
    method: event.method,
  });
}
