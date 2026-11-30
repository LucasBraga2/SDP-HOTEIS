import request from 'supertest';
import express from 'express';
import paymentRoutes from '../routes/payment.routes';

// Mock database
const mockQuery = jest.fn();
jest.mock('../database', () => ({
  getPool: () => ({
    query: mockQuery,
  }),
}));

// Mock RabbitMQ
jest.mock('../rabbitmq', () => ({
  publishEvent: jest.fn().mockResolvedValue(undefined),
  connectRabbitMQ: jest.fn().mockResolvedValue(undefined),
  closeRabbitMQ: jest.fn().mockResolvedValue(undefined),
}));
import { publishEvent } from '../rabbitmq';
const mockPublishEvent = publishEvent as jest.Mock;

// Mock logger
jest.mock('../logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

// Mock metrics
jest.mock('../metrics', () => ({
  paymentsProcessed: { inc: jest.fn() },
  httpRequestDuration: { observe: jest.fn() },
  httpRequestsTotal: { inc: jest.fn() },
  register: { metrics: jest.fn(), contentType: 'text/plain' },
}));

// Setup Express app for testing
const app = express();
app.use(express.json());
app.use('/payments', paymentRoutes);

describe('Payment Routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Override Math.random to avoid random failures in tests
    jest.spyOn(Math, 'random').mockReturnValue(0.5);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('GET /payments/health', () => {
    it('should return health status', async () => {
      const res = await request(app).get('/payments/health');

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.service).toBe('payment-service');
      expect(res.body).toHaveProperty('timestamp');
    });
  });

  describe('POST /payments', () => {
    const validPayload = {
      booking_id: 1,
      method: 'card' as const,
      amount: 500.00,
    };

    const mockBooking = {
      id: 1,
      code: 'SA-ABC12345',
      status: 'pendente',
      guest_name: 'John Doe',
      guest_email: 'john@example.com',
      room_number: '101',
      checkin_date: '2026-12-01',
      checkout_date: '2026-12-05',
    };

    const mockPayment = {
      id: 10,
      booking_id: 1,
      method: 'card',
      amount: 500.00,
      status: 'pending',
      created_at: '2026-11-27T10:00:00Z',
    };

    it('should process payment successfully (pending -> confirmed -> event published)', async () => {
      // 1st call: SELECT booking
      mockQuery.mockResolvedValueOnce({ rows: [mockBooking] });
      // 2nd call: SELECT existing confirmed payment
      mockQuery.mockResolvedValueOnce({ rows: [] });
      // 3rd call: INSERT payment
      mockQuery.mockResolvedValueOnce({ rows: [mockPayment] });
      // 4th call: UPDATE payment to confirmed
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const res = await request(app)
        .post('/payments')
        .send(validPayload);

      expect(res.status).toBe(200);
      expect(res.body.payment.status).toBe('confirmed');
      expect(res.body.payment.id).toBe(10);
      expect(res.body.payment.booking_id).toBe(1);
      expect(res.body.payment.method).toBe('card');
      expect(res.body.payment.amount).toBe(500.00);
      expect(res.body.booking_code).toBe('SA-ABC12345');

      // Verify event was published
      expect(mockPublishEvent).toHaveBeenCalledWith(
        'payment.confirmed',
        expect.objectContaining({
          type: 'payment.confirmed',
          payment_id: 10,
          booking_id: 1,
          booking_code: 'SA-ABC12345',
          amount: 500.00,
          method: 'card',
        })
      );
    });

    it('should return 404 for non-existent booking', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const res = await request(app)
        .post('/payments')
        .send(validPayload);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Booking not found');
    });

    it('should return 400 for already confirmed booking', async () => {
      const confirmedBooking = { ...mockBooking, status: 'confirmada' };
      mockQuery.mockResolvedValueOnce({ rows: [confirmedBooking] });

      const res = await request(app)
        .post('/payments')
        .send(validPayload);

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Cannot process payment');
      expect(res.body.error).toContain('confirmada');
    });

    it('should return 400 if payment already confirmed for booking', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [mockBooking] });
      mockQuery.mockResolvedValueOnce({ rows: [{ id: 5 }] }); // existing confirmed payment

      const res = await request(app)
        .post('/payments')
        .send(validPayload);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Payment already confirmed for this booking');
    });

    it('should publish payment.confirmed event with correct data', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [mockBooking] });
      mockQuery.mockResolvedValueOnce({ rows: [] });
      mockQuery.mockResolvedValueOnce({ rows: [mockPayment] });
      mockQuery.mockResolvedValueOnce({ rows: [] });

      await request(app)
        .post('/payments')
        .send(validPayload);

      expect(mockPublishEvent).toHaveBeenCalledTimes(1);
      const [routingKey, event] = mockPublishEvent.mock.calls[0];

      expect(routingKey).toBe('payment.confirmed');
      expect(event.type).toBe('payment.confirmed');
      expect(event.payment_id).toBe(10);
      expect(event.booking_id).toBe(1);
      expect(event.booking_code).toBe('SA-ABC12345');
      expect(event.amount).toBe(500.00);
      expect(event.method).toBe('card');
      expect(event).toHaveProperty('timestamp');
    });

    it('should simulate payment failure and publish payment.failed event', async () => {
      // Force random failure
      jest.spyOn(Math, 'random').mockReturnValue(0.01); // < 0.05 triggers failure

      mockQuery.mockResolvedValueOnce({ rows: [mockBooking] });
      mockQuery.mockResolvedValueOnce({ rows: [] });
      mockQuery.mockResolvedValueOnce({ rows: [mockPayment] });
      // UPDATE payment to failed
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const res = await request(app)
        .post('/payments')
        .send(validPayload);

      expect(res.status).toBe(402);
      expect(res.body.error).toBe('Payment processing failed');
      expect(res.body.payment.status).toBe('failed');

      expect(mockPublishEvent).toHaveBeenCalledWith(
        'payment.failed',
        expect.objectContaining({
          type: 'payment.failed',
          payment_id: 10,
          booking_id: 1,
        })
      );
    });

    it('should generate booking code when booking has no code', async () => {
      const bookingNoCode = { ...mockBooking, code: null };
      mockQuery.mockResolvedValueOnce({ rows: [bookingNoCode] });
      mockQuery.mockResolvedValueOnce({ rows: [] });
      mockQuery.mockResolvedValueOnce({ rows: [mockPayment] });
      // UPDATE payment to confirmed
      mockQuery.mockResolvedValueOnce({ rows: [] });
      // UPDATE booking code
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const res = await request(app)
        .post('/payments')
        .send(validPayload);

      expect(res.status).toBe(200);
      expect(res.body.booking_code).toMatch(/^SA-/);
    });

    it('should return 400 for missing required fields', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ booking_id: 1 });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Missing required fields');
    });

    it('should return 400 for invalid payment method', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ booking_id: 1, method: 'bitcoin', amount: 100 });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Invalid payment method');
    });

    it('should return 400 for negative amount', async () => {
      const res = await request(app)
        .post('/payments')
        .send({ booking_id: 1, method: 'pix', amount: -50 });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Amount must be greater than zero');
    });

    it('should handle database errors gracefully', async () => {
      mockQuery.mockRejectedValueOnce(new Error('Database connection lost'));

      const res = await request(app)
        .post('/payments')
        .send(validPayload);

      expect(res.status).toBe(500);
      expect(res.body.error).toBe('Internal server error');
    });
  });

  describe('GET /payments/:bookingId', () => {
    it('should return payment status for a booking', async () => {
      const mockPayments = [
        {
          id: 10,
          booking_id: 1,
          method: 'card',
          amount: 500.00,
          status: 'confirmed',
          created_at: '2026-11-27T10:00:00Z',
        },
      ];

      mockQuery.mockResolvedValueOnce({ rows: mockPayments });

      const res = await request(app).get('/payments/1');

      expect(res.status).toBe(200);
      expect(res.body.payments).toHaveLength(1);
      expect(res.body.payments[0].status).toBe('confirmed');
      expect(res.body.payments[0].booking_id).toBe(1);
    });

    it('should return 404 when no payments found', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const res = await request(app).get('/payments/999');

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('No payments found for this booking');
    });

    it('should return 400 for invalid booking ID', async () => {
      const res = await request(app).get('/payments/abc');

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Invalid booking ID');
    });

    it('should handle database errors gracefully', async () => {
      mockQuery.mockRejectedValueOnce(new Error('DB error'));

      const res = await request(app).get('/payments/1');

      expect(res.status).toBe(500);
      expect(res.body.error).toBe('Internal server error');
    });
  });
});
