import { Router, Request, Response } from 'express';
import { getPool } from '../database';
import { getRedis } from '../redis';
import { acquireLock, releaseLock } from '../lock';
import { publishEvent } from '../rabbitmq';
import { logger } from '../logger';
import { config } from '../config';
import { bookingCreationDuration, bookingsCreatedTotal, lockContentionTotal } from '../metrics';
import {
  ROUTING_KEYS,
  REDIS_KEYS,
  CACHE_TTL_SECONDS,
  BOOKING_CODE_PREFIX,
} from '@shared/constants';
import { CreateBookingDTO, BookingEvent, BookingStatus } from '@shared/types';

const router = Router();

// Helper: generate booking code SA-XXXXX
function generateBookingCode(): string {
  const digits = Math.floor(10000 + Math.random() * 90000).toString();
  return `${BOOKING_CODE_PREFIX}-${digits}`;
}

// GET /bookings/health - Health check
router.get('/health', async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    await pool.query('SELECT 1');
    res.json({ status: 'healthy', service: 'booking-service', timestamp: new Date().toISOString() });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Health check failed', { error: message });
    res.status(503).json({ status: 'unhealthy', error: message });
  }
});

// GET /bookings/availability?checkin=YYYY-MM-DD&checkout=YYYY-MM-DD&guests=N
router.get('/availability', async (req: Request, res: Response) => {
  try {
    const { checkin, checkout, guests } = req.query;

    if (!checkin || !checkout) {
      return res.status(400).json({ error: 'checkin and checkout dates are required' });
    }

    const checkinDate = checkin as string;
    const checkoutDate = checkout as string;
    const guestsCount = parseInt((guests as string) || '1', 10);

    // Check Redis cache first (graceful degradation if Redis is down)
    let cacheKey: string | null = null;
    try {
      const redis = getRedis();
      cacheKey = REDIS_KEYS.AVAILABILITY_CACHE(checkinDate, checkoutDate, guestsCount);
      const cached = await redis.get(cacheKey);

      if (cached) {
        logger.debug('Availability cache hit', { checkin: checkinDate, checkout: checkoutDate, guests: guestsCount });
        return res.json(JSON.parse(cached));
      }
    } catch {
      logger.warn('Redis unavailable, skipping availability cache');
      cacheKey = null;
    }

    // Query available room types: rooms with no overlapping active bookings
    const pool = getPool();
    const query = `
      SELECT
        rt.id AS type_id,
        rt.name AS type_name,
        rt.capacity,
        rt.price_per_night,
        rt.description,
        rt.amenities,
        COUNT(r.number) AS available_rooms
      FROM room_types rt
      INNER JOIN rooms r ON r.type_id = rt.id AND r.active = true
      WHERE r.number NOT IN (
        SELECT b.room_number
        FROM bookings b
        WHERE b.status NOT IN ('cancelada', 'checkout')
        AND b.checkin_date < $2
        AND b.checkout_date > $1
      )
      AND rt.capacity >= $3
      GROUP BY rt.id, rt.name, rt.capacity, rt.price_per_night, rt.description, rt.amenities
      HAVING COUNT(r.number) > 0
      ORDER BY rt.price_per_night ASC
    `;

    const result = await pool.query(query, [checkinDate, checkoutDate, guestsCount]);

    const availability = result.rows.map((row: any) => ({
      type_id: row.type_id,
      type_name: row.type_name,
      capacity: row.capacity,
      price_per_night: parseFloat(row.price_per_night),
      description: row.description,
      amenities: row.amenities,
      available_rooms: parseInt(row.available_rooms, 10),
    }));

    // Cache result for 30 seconds (skip if Redis unavailable)
    if (cacheKey) {
      try {
        const redis = getRedis();
        await redis.set(cacheKey, JSON.stringify(availability), 'EX', CACHE_TTL_SECONDS);
      } catch {
        logger.warn('Redis unavailable, skipping cache write');
      }
    }

    logger.info('Availability query executed', {
      checkin: checkinDate,
      checkout: checkoutDate,
      guests: guestsCount,
      results: availability.length,
    });

    return res.json(availability);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Error querying availability', { error: message });
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /bookings - Create booking (CRITICAL FLOW with distributed lock)
router.post('/', async (req: Request, res: Response) => {
  const timer = bookingCreationDuration.startTimer();

  try {
    const {
      room_type_id,
      guest_name,
      guest_email,
      checkin_date,
      checkout_date,
      adults,
      children,
    }: CreateBookingDTO = req.body;

    // Validate required fields
    if (!room_type_id || !guest_name || !guest_email || !checkin_date || !checkout_date || !adults) {
      timer({ status: 'validation_error' });
      return res.status(400).json({ error: 'Missing required fields: room_type_id, guest_name, guest_email, checkin_date, checkout_date, adults' });
    }

    if (new Date(checkin_date) >= new Date(checkout_date)) {
      timer({ status: 'validation_error' });
      return res.status(400).json({ error: 'checkout_date must be after checkin_date' });
    }

    const pool = getPool();

    // Step 1: Find a free room of the requested type
    const freeRoomQuery = `
      SELECT r.number
      FROM rooms r
      WHERE r.type_id = $1
      AND r.active = true
      AND r.number NOT IN (
        SELECT b.room_number
        FROM bookings b
        WHERE b.status NOT IN ('cancelada', 'checkout')
        AND b.checkin_date < $3
        AND b.checkout_date > $2
      )
      LIMIT 1
    `;

    const freeRoomResult = await pool.query(freeRoomQuery, [room_type_id, checkin_date, checkout_date]);

    if (freeRoomResult.rows.length === 0) {
      timer({ status: 'no_rooms' });
      return res.status(409).json({ error: 'No rooms available for the selected type and dates' });
    }

    const roomNumber = freeRoomResult.rows[0].number;

    // Step 2: Acquire distributed lock on the room (can be disabled for baseline tests)
    let lockValue: string | null = null;

    if (config.lockEnabled) {
      const lockResult = await acquireLock(roomNumber);

      if (!lockResult.acquired) {
        lockContentionTotal.inc({ reason: lockResult.reason });
        if (lockResult.reason === 'unavailable') {
          // Fail-closed: refuse booking when Redis is down
          timer({ status: 'redis_unavailable' });
          return res.status(503).json({ error: 'Service temporarily unavailable (lock store unreachable)' });
        }
        // Lock held by another process
        timer({ status: 'lock_conflict' });
        return res.status(409).json({ error: 'Room temporarily locked, try again' });
      }

      lockValue = lockResult.value;
    } else {
      logger.warn('Distributed lock DISABLED (LOCK_ENABLED=false)', { room: roomNumber });
    }

    try {
      // Step 3: INSIDE the lock - run overlap check in PostgreSQL
      const overlapQuery = `
        SELECT COUNT(*) FROM bookings
        WHERE room_number = $1
        AND status NOT IN ('cancelada', 'checkout')
        AND checkin_date < $2 AND checkout_date > $3
      `;

      const overlapResult = await pool.query(overlapQuery, [roomNumber, checkout_date, checkin_date]);
      const overlapCount = parseInt(overlapResult.rows[0].count, 10);

      if (overlapCount > 0) {
        // Step 4: Overlap found - release lock and return conflict
        if (lockValue) await releaseLock(roomNumber, lockValue);
        timer({ status: 'overlap_conflict' });
        return res.status(409).json({ error: 'Room no longer available' });
      }

      // Step 5: No overlap - insert booking with status 'pendente'
      const bookingCode = generateBookingCode();

      const insertQuery = `
        INSERT INTO bookings (code, room_number, guest_name, guest_email, checkin_date, checkout_date, adults, children, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pendente')
        RETURNING *
      `;

      const insertResult = await pool.query(insertQuery, [
        bookingCode,
        roomNumber,
        guest_name,
        guest_email,
        checkin_date,
        checkout_date,
        adults,
        children || 0,
      ]);

      const booking = insertResult.rows[0];

      // Step 6: Release the lock via Lua script
      if (lockValue) await releaseLock(roomNumber, lockValue);

      // Step 7: Publish booking.created event to RabbitMQ
      const event: BookingEvent = {
        type: 'booking.created',
        booking_id: booking.id,
        booking_code: booking.code,
        room_number: booking.room_number,
        guest_name: booking.guest_name,
        guest_email: booking.guest_email,
        checkin_date: booking.checkin_date,
        checkout_date: booking.checkout_date,
        timestamp: new Date().toISOString(),
      };

      try {
        await publishEvent(ROUTING_KEYS.BOOKING_CREATED, event);
      } catch (publishErr) {
        logger.error('Failed to publish booking.created event', {
          booking_id: booking.id,
          error: publishErr instanceof Error ? publishErr.message : String(publishErr),
        });
        // Do not fail the booking creation if event publishing fails
      }

      // Step 8: Invalidate availability cache (skip if Redis unavailable)
      try {
        const redis = getRedis();
        const cachePattern = 'availability:*';
        const keys = await redis.keys(cachePattern);
        if (keys.length > 0) {
          await redis.del(...keys);
        }
      } catch {
        logger.warn('Redis unavailable, skipping cache invalidation');
      }

      timer({ status: 'success' });
      bookingsCreatedTotal.inc();

      logger.info('Booking created successfully', {
        booking_id: booking.id,
        code: booking.code,
        room_number: roomNumber,
        status: 'pendente',
        lock_enabled: config.lockEnabled,
      });

      return res.status(201).json(booking);
    } catch (innerErr) {
      // If anything fails inside the lock, release it
      if (lockValue) await releaseLock(roomNumber, lockValue);
      throw innerErr;
    }
  } catch (err) {
    timer({ status: 'error' });
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Error creating booking', { error: message });
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /bookings/map?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD - Admin reservation map
router.get('/map', async (req: Request, res: Response) => {
  try {
    const { start_date, end_date } = req.query;

    if (!start_date || !end_date) {
      return res.status(400).json({ error: 'start_date and end_date are required' });
    }

    const pool = getPool();
    const query = `
      SELECT
        b.id,
        b.code,
        b.room_number,
        b.guest_name,
        b.checkin_date,
        b.checkout_date,
        b.status,
        r.type_id,
        rt.name AS room_type_name,
        r.floor
      FROM bookings b
      INNER JOIN rooms r ON r.number = b.room_number
      INNER JOIN room_types rt ON rt.id = r.type_id
      WHERE b.checkin_date < $2 AND b.checkout_date > $1
      AND b.status NOT IN ('cancelada')
      ORDER BY r.floor, r.number, b.checkin_date
    `;

    const result = await pool.query(query, [start_date as string, end_date as string]);

    logger.info('Reservation map queried', {
      start_date: start_date as string,
      end_date: end_date as string,
      results: result.rows.length,
    });

    return res.json(result.rows);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Error querying reservation map', { error: message });
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /bookings/:id - Get booking details
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const pool = getPool();

    const query = `
      SELECT
        b.*,
        r.type_id,
        rt.name AS room_type_name,
        rt.price_per_night,
        r.floor
      FROM bookings b
      INNER JOIN rooms r ON r.number = b.room_number
      INNER JOIN room_types rt ON rt.id = r.type_id
      WHERE b.id = $1
    `;

    const result = await pool.query(query, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Booking not found' });
    }

    return res.json(result.rows[0]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Error fetching booking', { error: message, id: req.params.id });
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /bookings/:id/checkin - Change status to 'checkin'
router.patch('/:id/checkin', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const pool = getPool();

    // Verify booking exists and is in a valid state for checkin
    const checkQuery = `SELECT * FROM bookings WHERE id = $1`;
    const checkResult = await pool.query(checkQuery, [id]);

    if (checkResult.rows.length === 0) {
      return res.status(404).json({ error: 'Booking not found' });
    }

    const booking = checkResult.rows[0];

    if (booking.status !== 'confirmada' && booking.status !== 'pendente') {
      return res.status(400).json({
        error: `Cannot check in: booking status is '${booking.status}'. Expected 'confirmada' or 'pendente'.`,
      });
    }

    // Update status to checkin
    const updateQuery = `
      UPDATE bookings SET status = 'checkin', updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `;
    const updateResult = await pool.query(updateQuery, [id]);
    const updatedBooking = updateResult.rows[0];

    // Publish event
    const event: BookingEvent = {
      type: 'booking.checkin',
      booking_id: updatedBooking.id,
      booking_code: updatedBooking.code,
      room_number: updatedBooking.room_number,
      guest_name: updatedBooking.guest_name,
      guest_email: updatedBooking.guest_email,
      checkin_date: updatedBooking.checkin_date,
      checkout_date: updatedBooking.checkout_date,
      timestamp: new Date().toISOString(),
    };

    try {
      await publishEvent(ROUTING_KEYS.BOOKING_CHECKIN, event);
    } catch (publishErr) {
      logger.error('Failed to publish booking.checkin event', {
        booking_id: updatedBooking.id,
        error: publishErr instanceof Error ? publishErr.message : String(publishErr),
      });
    }

    logger.info('Booking checked in', {
      booking_id: updatedBooking.id,
      code: updatedBooking.code,
    });

    return res.json(updatedBooking);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Error during checkin', { error: message, id: req.params.id });
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /bookings/:id/checkout - Change status to 'checkout'
router.patch('/:id/checkout', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const pool = getPool();

    // Verify booking exists and is in checkin state
    const checkQuery = `SELECT * FROM bookings WHERE id = $1`;
    const checkResult = await pool.query(checkQuery, [id]);

    if (checkResult.rows.length === 0) {
      return res.status(404).json({ error: 'Booking not found' });
    }

    const booking = checkResult.rows[0];

    if (booking.status !== 'checkin') {
      return res.status(400).json({
        error: `Cannot check out: booking status is '${booking.status}'. Expected 'checkin'.`,
      });
    }

    // Update status to checkout
    const updateQuery = `
      UPDATE bookings SET status = 'checkout', updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `;
    const updateResult = await pool.query(updateQuery, [id]);
    const updatedBooking = updateResult.rows[0];

    // Publish event
    const event: BookingEvent = {
      type: 'booking.checkout',
      booking_id: updatedBooking.id,
      booking_code: updatedBooking.code,
      room_number: updatedBooking.room_number,
      guest_name: updatedBooking.guest_name,
      guest_email: updatedBooking.guest_email,
      checkin_date: updatedBooking.checkin_date,
      checkout_date: updatedBooking.checkout_date,
      timestamp: new Date().toISOString(),
    };

    try {
      await publishEvent(ROUTING_KEYS.BOOKING_CHECKOUT, event);
    } catch (publishErr) {
      logger.error('Failed to publish booking.checkout event', {
        booking_id: updatedBooking.id,
        error: publishErr instanceof Error ? publishErr.message : String(publishErr),
      });
    }

    // Invalidate availability cache after checkout (skip if Redis unavailable)
    try {
      const redis = getRedis();
      const keys = await redis.keys('availability:*');
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    } catch {
      logger.warn('Redis unavailable, skipping cache invalidation after checkout');
    }

    logger.info('Booking checked out', {
      booking_id: updatedBooking.id,
      code: updatedBooking.code,
    });

    return res.json(updatedBooking);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Error during checkout', { error: message, id: req.params.id });
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
