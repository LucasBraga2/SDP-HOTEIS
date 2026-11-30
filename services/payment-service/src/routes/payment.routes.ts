import { Router, Request, Response } from 'express';
import { getPool } from '../database';
import { publishEvent } from '../rabbitmq';
import { logger } from '../logger';
import { paymentsProcessed } from '../metrics';
import { ROUTING_KEYS, BOOKING_CODE_PREFIX } from '@shared/constants';
import { CreatePaymentDTO, PaymentEvent, PaymentMethod } from '@shared/types';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

// Health check
router.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'payment-service', timestamp: new Date().toISOString() });
});

// Process payment
router.post('/', async (req: Request, res: Response) => {
  const { booking_id, method, amount } = req.body as CreatePaymentDTO;

  // Validate input
  if (!booking_id || !method || !amount) {
    return res.status(400).json({ error: 'Missing required fields: booking_id, method, amount' });
  }

  if (!['card', 'pix'].includes(method)) {
    return res.status(400).json({ error: 'Invalid payment method. Must be "card" or "pix"' });
  }

  if (amount <= 0) {
    return res.status(400).json({ error: 'Amount must be greater than zero' });
  }

  const pool = getPool();

  try {
    // 1. Validate booking exists and is in 'pendente' status
    const bookingResult = await pool.query(
      'SELECT id, code, status, guest_name, guest_email, room_number, checkin_date, checkout_date FROM bookings WHERE id = $1',
      [booking_id]
    );

    if (bookingResult.rows.length === 0) {
      return res.status(404).json({ error: 'Booking not found' });
    }

    const booking = bookingResult.rows[0];

    if (booking.status !== 'pendente') {
      return res.status(400).json({
        error: `Cannot process payment for booking with status "${booking.status}". Booking must be in "pendente" status.`,
      });
    }

    // Check if there's already a confirmed payment for this booking
    const existingPayment = await pool.query(
      "SELECT id FROM payments WHERE booking_id = $1 AND status = 'confirmed'",
      [booking_id]
    );

    if (existingPayment.rows.length > 0) {
      return res.status(400).json({ error: 'Payment already confirmed for this booking' });
    }

    // 2. INSERT payment with status='pending'
    const paymentResult = await pool.query(
      'INSERT INTO payments (booking_id, method, amount, status) VALUES ($1, $2, $3, $4) RETURNING *',
      [booking_id, method, amount, 'pending']
    );

    const payment = paymentResult.rows[0];

    logger.info('Payment created', { payment_id: payment.id, booking_id, method, amount });

    // 3. Simulate processing (5% random failure rate for testing)
    const isFailure = Math.random() < 0.05;

    if (isFailure) {
      // Payment failed
      await pool.query(
        "UPDATE payments SET status = 'failed' WHERE id = $1",
        [payment.id]
      );

      const bookingCode = booking.code || `${BOOKING_CODE_PREFIX}-${booking_id}`;

      const failedEvent: PaymentEvent = {
        type: 'payment.failed',
        payment_id: payment.id,
        booking_id: booking_id,
        booking_code: bookingCode,
        amount: amount,
        method: method as PaymentMethod,
        timestamp: new Date().toISOString(),
      };

      await publishEvent(ROUTING_KEYS.PAYMENT_FAILED, failedEvent);

      paymentsProcessed.inc({ status: 'failed', method });

      logger.warn('Payment failed (simulated)', { payment_id: payment.id, booking_id });

      return res.status(402).json({
        error: 'Payment processing failed',
        payment: {
          id: payment.id,
          booking_id,
          method,
          amount,
          status: 'failed',
        },
      });
    }

    // 4. UPDATE payment status to 'confirmed'
    await pool.query(
      "UPDATE payments SET status = 'confirmed' WHERE id = $1",
      [payment.id]
    );

    // 5. Generate confirmation code if booking doesn't have one
    let bookingCode = booking.code;
    if (!bookingCode) {
      bookingCode = `${BOOKING_CODE_PREFIX}-${uuidv4().substring(0, 8).toUpperCase()}`;
      await pool.query(
        'UPDATE bookings SET code = $1 WHERE id = $2',
        [bookingCode, booking_id]
      );
    }

    // 6. Publish payment.confirmed event
    const confirmedEvent: PaymentEvent = {
      type: 'payment.confirmed',
      payment_id: payment.id,
      booking_id: booking_id,
      booking_code: bookingCode,
      amount: amount,
      method: method as PaymentMethod,
      timestamp: new Date().toISOString(),
    };

    await publishEvent(ROUTING_KEYS.PAYMENT_CONFIRMED, confirmedEvent);

    paymentsProcessed.inc({ status: 'confirmed', method });

    logger.info('Payment confirmed', {
      payment_id: payment.id,
      booking_id,
      booking_code: bookingCode,
    });

    // 7. Return 200 with payment details + booking code
    return res.status(200).json({
      payment: {
        id: payment.id,
        booking_id,
        method,
        amount,
        status: 'confirmed',
      },
      booking_code: bookingCode,
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    logger.error('Error processing payment', { error: errMsg, booking_id });
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// Get payment status for a booking
router.get('/:bookingId', async (req: Request, res: Response) => {
  const bookingId = parseInt(req.params.bookingId, 10);

  if (isNaN(bookingId)) {
    return res.status(400).json({ error: 'Invalid booking ID' });
  }

  const pool = getPool();

  try {
    const result = await pool.query(
      'SELECT * FROM payments WHERE booking_id = $1 ORDER BY created_at DESC',
      [bookingId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'No payments found for this booking' });
    }

    return res.json({ payments: result.rows });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    logger.error('Error fetching payment status', { error: errMsg, bookingId });
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
