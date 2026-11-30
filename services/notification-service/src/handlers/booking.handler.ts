import { BookingEvent } from '@shared/types';
import { getPool } from '../database';
import { logger } from '../logger';
import { eventsProcessedTotal } from '../metrics';

export async function handleBookingCreated(event: BookingEvent): Promise<void> {
  const pool = getPool();

  // Insert notification log
  await pool.query(
    `INSERT INTO notifications (booking_id, event_type, payload) VALUES ($1, $2, $3)`,
    [event.booking_id, event.type, JSON.stringify(event)],
  );

  eventsProcessedTotal.inc({ event_type: 'booking.created' });

  logger.info(`New booking ${event.booking_code} created for room ${event.room_number}`, {
    booking_id: event.booking_id,
    booking_code: event.booking_code,
    room_number: event.room_number,
    guest_name: event.guest_name,
    checkin_date: event.checkin_date,
    checkout_date: event.checkout_date,
  });
}

export async function handleBookingCheckin(event: BookingEvent): Promise<void> {
  const pool = getPool();

  // Insert notification log
  await pool.query(
    `INSERT INTO notifications (booking_id, event_type, payload) VALUES ($1, $2, $3)`,
    [event.booking_id, event.type, JSON.stringify(event)],
  );

  eventsProcessedTotal.inc({ event_type: 'booking.checkin' });

  logger.info(`Guest checked in - booking ${event.booking_code}`, {
    booking_id: event.booking_id,
    booking_code: event.booking_code,
    room_number: event.room_number,
    guest_name: event.guest_name,
  });
}

export async function handleBookingCheckout(event: BookingEvent): Promise<void> {
  const pool = getPool();

  // Insert notification log
  await pool.query(
    `INSERT INTO notifications (booking_id, event_type, payload) VALUES ($1, $2, $3)`,
    [event.booking_id, event.type, JSON.stringify(event)],
  );

  eventsProcessedTotal.inc({ event_type: 'booking.checkout' });

  logger.info(`Guest checked out - booking ${event.booking_code}`, {
    booking_id: event.booking_id,
    booking_code: event.booking_code,
    room_number: event.room_number,
    guest_name: event.guest_name,
  });
}
