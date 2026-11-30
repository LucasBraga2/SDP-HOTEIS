import request from 'supertest';
import express from 'express';
import bookingRoutes from '../routes/booking.routes';

// --- Mocks ---

const mockPoolQuery = jest.fn();
const mockRedisGet = jest.fn();
const mockRedisSet = jest.fn();
const mockRedisKeys = jest.fn();
const mockRedisDel = jest.fn();
const mockAcquireLock = jest.fn();
const mockReleaseLock = jest.fn();
const mockPublishEvent = jest.fn();

jest.mock('../database', () => ({
  getPool: () => ({
    query: mockPoolQuery,
  }),
}));

jest.mock('../redis', () => ({
  getRedis: () => ({
    get: mockRedisGet,
    set: mockRedisSet,
    keys: mockRedisKeys,
    del: mockRedisDel,
  }),
}));

jest.mock('../lock', () => ({
  acquireLock: (...args: unknown[]) => mockAcquireLock(...args),
  releaseLock: (...args: unknown[]) => mockReleaseLock(...args),
}));

jest.mock('../rabbitmq', () => ({
  publishEvent: (...args: unknown[]) => mockPublishEvent(...args),
}));

jest.mock('../logger', () => ({
  logger: {
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('../metrics', () => ({
  bookingCreationDuration: {
    startTimer: () => jest.fn(),
  },
}));

jest.mock('@shared/constants', () => ({
  ROUTING_KEYS: {
    BOOKING_CREATED: 'booking.created',
    BOOKING_CHECKIN: 'booking.checkin',
    BOOKING_CHECKOUT: 'booking.checkout',
    BOOKING_CANCELLED: 'booking.cancelled',
  },
  REDIS_KEYS: {
    AVAILABILITY_CACHE: (checkin: string, checkout: string, guests: number) =>
      `availability:${checkin}:${checkout}:${guests}`,
  },
  CACHE_TTL_SECONDS: 30,
  BOOKING_CODE_PREFIX: 'SA',
}));

jest.mock('@shared/types', () => ({}));

// --- App setup ---

const app = express();
app.use(express.json());
app.use('/bookings', bookingRoutes);

// --- Tests ---

describe('Booking Routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRedisKeys.mockResolvedValue([]);
    mockRedisDel.mockResolvedValue(0);
  });

  // ==================== AVAILABILITY ====================

  describe('GET /bookings/availability', () => {
    it('should return available room types', async () => {
      mockRedisGet.mockResolvedValue(null);
      mockRedisSet.mockResolvedValue('OK');

      const availabilityData = [
        {
          type_id: 'standard',
          type_name: 'Standard',
          capacity: 2,
          price_per_night: '200.00',
          description: 'Standard room',
          amenities: ['wifi', 'tv'],
          available_rooms: '5',
        },
      ];
      mockPoolQuery.mockResolvedValue({ rows: availabilityData });

      const res = await request(app)
        .get('/bookings/availability')
        .query({ checkin: '2025-01-10', checkout: '2025-01-15', guests: '2' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].type_name).toBe('Standard');
      expect(res.body[0].price_per_night).toBe(200);
      expect(res.body[0].available_rooms).toBe(5);
    });

    it('should return cached data when available', async () => {
      const cachedData = JSON.stringify([{ type_name: 'Cached Standard', available_rooms: 3 }]);
      mockRedisGet.mockResolvedValue(cachedData);

      const res = await request(app)
        .get('/bookings/availability')
        .query({ checkin: '2025-01-10', checkout: '2025-01-15', guests: '2' });

      expect(res.status).toBe(200);
      expect(res.body[0].type_name).toBe('Cached Standard');
      expect(mockPoolQuery).not.toHaveBeenCalled();
    });

    it('should return 400 when checkin or checkout is missing', async () => {
      const res = await request(app).get('/bookings/availability').query({ checkin: '2025-01-10' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('checkin and checkout dates are required');
    });
  });

  // ==================== CREATE BOOKING ====================

  describe('POST /bookings', () => {
    const validBookingPayload = {
      room_type_id: 'standard',
      guest_name: 'John Doe',
      guest_email: 'john@example.com',
      checkin_date: '2025-01-10',
      checkout_date: '2025-01-15',
      adults: 2,
      children: 0,
    };

    it('should create a booking with full flow: lock -> check -> insert -> unlock -> publish', async () => {
      // Step 1: free room found
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ number: '101' }] });
      // Step 2: lock acquired
      mockAcquireLock.mockResolvedValue('lock-uuid-123');
      // Step 3: overlap check - no overlap
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ count: '0' }] });
      // Step 4: insert booking
      const insertedBooking = {
        id: 1,
        code: 'SA-12345',
        room_number: '101',
        guest_name: 'John Doe',
        guest_email: 'john@example.com',
        checkin_date: '2025-01-10',
        checkout_date: '2025-01-15',
        adults: 2,
        children: 0,
        status: 'pendente',
        created_at: '2025-01-01T00:00:00Z',
      };
      mockPoolQuery.mockResolvedValueOnce({ rows: [insertedBooking] });
      // Step 5: release lock
      mockReleaseLock.mockResolvedValue(true);
      // Step 6: publish event
      mockPublishEvent.mockResolvedValue(undefined);

      const res = await request(app).post('/bookings').send(validBookingPayload);

      expect(res.status).toBe(201);
      expect(res.body.code).toMatch(/^SA-/);
      expect(res.body.status).toBe('pendente');
      expect(res.body.room_number).toBe('101');

      // Verify the full flow
      expect(mockAcquireLock).toHaveBeenCalledWith('101');
      expect(mockReleaseLock).toHaveBeenCalledWith('101', 'lock-uuid-123');
      expect(mockPublishEvent).toHaveBeenCalledWith(
        'booking.created',
        expect.objectContaining({
          type: 'booking.created',
          booking_id: 1,
          room_number: '101',
        })
      );
    });

    it('should return booking with status pendente, NOT confirmada', async () => {
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ number: '101' }] });
      mockAcquireLock.mockResolvedValue('lock-uuid');
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ count: '0' }] });
      mockPoolQuery.mockResolvedValueOnce({
        rows: [{
          id: 1,
          code: 'SA-99999',
          room_number: '101',
          guest_name: 'Jane Doe',
          guest_email: 'jane@example.com',
          checkin_date: '2025-02-01',
          checkout_date: '2025-02-05',
          adults: 1,
          children: 0,
          status: 'pendente',
          created_at: '2025-01-01T00:00:00Z',
        }],
      });
      mockReleaseLock.mockResolvedValue(true);
      mockPublishEvent.mockResolvedValue(undefined);

      const res = await request(app).post('/bookings').send({
        ...validBookingPayload,
        guest_name: 'Jane Doe',
        guest_email: 'jane@example.com',
      });

      expect(res.status).toBe(201);
      expect(res.body.status).toBe('pendente');
      expect(res.body.status).not.toBe('confirmada');
    });

    it('should return 409 when lock cannot be acquired (concurrent booking)', async () => {
      // Free room found
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ number: '101' }] });
      // Lock fails (held by another request)
      mockAcquireLock.mockResolvedValue(null);

      const res = await request(app).post('/bookings').send(validBookingPayload);

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('Room temporarily locked, try again');
    });

    it('should return 409 when overlap is detected inside the lock', async () => {
      // Free room found
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ number: '101' }] });
      // Lock acquired
      mockAcquireLock.mockResolvedValue('lock-uuid-456');
      // Overlap check - overlap found!
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ count: '1' }] });
      // Lock released
      mockReleaseLock.mockResolvedValue(true);

      const res = await request(app).post('/bookings').send(validBookingPayload);

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('Room no longer available');
      // Verify lock was still released
      expect(mockReleaseLock).toHaveBeenCalledWith('101', 'lock-uuid-456');
    });

    it('should return 409 when no rooms are available for the type', async () => {
      mockPoolQuery.mockResolvedValueOnce({ rows: [] });

      const res = await request(app).post('/bookings').send(validBookingPayload);

      expect(res.status).toBe(409);
      expect(res.body.error).toContain('No rooms available');
    });

    it('should return 400 when required fields are missing', async () => {
      const res = await request(app).post('/bookings').send({ guest_name: 'John' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Missing required fields');
    });

    it('should return 400 when checkout_date is before checkin_date', async () => {
      const res = await request(app).post('/bookings').send({
        ...validBookingPayload,
        checkin_date: '2025-01-15',
        checkout_date: '2025-01-10',
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('checkout_date must be after checkin_date');
    });

    it('should release lock even if insert fails', async () => {
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ number: '101' }] });
      mockAcquireLock.mockResolvedValue('lock-uuid-789');
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ count: '0' }] });
      // Insert fails
      mockPoolQuery.mockRejectedValueOnce(new Error('DB insert error'));
      mockReleaseLock.mockResolvedValue(true);

      const res = await request(app).post('/bookings').send(validBookingPayload);

      expect(res.status).toBe(500);
      // Lock must be released even on error
      expect(mockReleaseLock).toHaveBeenCalledWith('101', 'lock-uuid-789');
    });

    it('should invalidate availability cache after successful booking', async () => {
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ number: '101' }] });
      mockAcquireLock.mockResolvedValue('lock-uuid');
      mockPoolQuery.mockResolvedValueOnce({ rows: [{ count: '0' }] });
      mockPoolQuery.mockResolvedValueOnce({
        rows: [{
          id: 1,
          code: 'SA-55555',
          room_number: '101',
          guest_name: 'John Doe',
          guest_email: 'john@example.com',
          checkin_date: '2025-01-10',
          checkout_date: '2025-01-15',
          adults: 2,
          children: 0,
          status: 'pendente',
          created_at: '2025-01-01T00:00:00Z',
        }],
      });
      mockReleaseLock.mockResolvedValue(true);
      mockPublishEvent.mockResolvedValue(undefined);
      mockRedisKeys.mockResolvedValue(['availability:2025-01-10:2025-01-15:2']);

      const res = await request(app).post('/bookings').send(validBookingPayload);

      expect(res.status).toBe(201);
      expect(mockRedisKeys).toHaveBeenCalledWith('availability:*');
      expect(mockRedisDel).toHaveBeenCalledWith('availability:2025-01-10:2025-01-15:2');
    });
  });

  // ==================== GET BOOKING ====================

  describe('GET /bookings/:id', () => {
    it('should return booking details', async () => {
      const booking = {
        id: 1,
        code: 'SA-12345',
        room_number: '101',
        guest_name: 'John Doe',
        status: 'pendente',
        type_id: 'standard',
        room_type_name: 'Standard',
        price_per_night: 200,
        floor: 1,
      };
      mockPoolQuery.mockResolvedValue({ rows: [booking] });

      const res = await request(app).get('/bookings/1');

      expect(res.status).toBe(200);
      expect(res.body.code).toBe('SA-12345');
    });

    it('should return 404 when booking not found', async () => {
      mockPoolQuery.mockResolvedValue({ rows: [] });

      const res = await request(app).get('/bookings/999');

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Booking not found');
    });
  });

  // ==================== CHECKIN / CHECKOUT ====================

  describe('PATCH /bookings/:id/checkin', () => {
    it('should change status to checkin and publish event', async () => {
      // Check query - booking found with confirmada status
      mockPoolQuery.mockResolvedValueOnce({
        rows: [{
          id: 1,
          code: 'SA-12345',
          room_number: '101',
          guest_name: 'John Doe',
          guest_email: 'john@example.com',
          checkin_date: '2025-01-10',
          checkout_date: '2025-01-15',
          status: 'confirmada',
        }],
      });
      // Update query
      mockPoolQuery.mockResolvedValueOnce({
        rows: [{
          id: 1,
          code: 'SA-12345',
          room_number: '101',
          guest_name: 'John Doe',
          guest_email: 'john@example.com',
          checkin_date: '2025-01-10',
          checkout_date: '2025-01-15',
          status: 'checkin',
        }],
      });
      mockPublishEvent.mockResolvedValue(undefined);

      const res = await request(app).patch('/bookings/1/checkin');

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('checkin');
      expect(mockPublishEvent).toHaveBeenCalledWith(
        'booking.checkin',
        expect.objectContaining({ type: 'booking.checkin', booking_id: 1 })
      );
    });

    it('should return 400 when booking is not in a valid state for checkin', async () => {
      mockPoolQuery.mockResolvedValueOnce({
        rows: [{ id: 1, status: 'checkout' }],
      });

      const res = await request(app).patch('/bookings/1/checkin');

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Cannot check in');
    });

    it('should return 404 when booking not found', async () => {
      mockPoolQuery.mockResolvedValueOnce({ rows: [] });

      const res = await request(app).patch('/bookings/999/checkin');

      expect(res.status).toBe(404);
    });
  });

  describe('PATCH /bookings/:id/checkout', () => {
    it('should change status to checkout and publish event', async () => {
      // Check query - booking in checkin state
      mockPoolQuery.mockResolvedValueOnce({
        rows: [{
          id: 1,
          code: 'SA-12345',
          room_number: '101',
          guest_name: 'John Doe',
          guest_email: 'john@example.com',
          checkin_date: '2025-01-10',
          checkout_date: '2025-01-15',
          status: 'checkin',
        }],
      });
      // Update query
      mockPoolQuery.mockResolvedValueOnce({
        rows: [{
          id: 1,
          code: 'SA-12345',
          room_number: '101',
          guest_name: 'John Doe',
          guest_email: 'john@example.com',
          checkin_date: '2025-01-10',
          checkout_date: '2025-01-15',
          status: 'checkout',
        }],
      });
      mockPublishEvent.mockResolvedValue(undefined);

      const res = await request(app).patch('/bookings/1/checkout');

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('checkout');
      expect(mockPublishEvent).toHaveBeenCalledWith(
        'booking.checkout',
        expect.objectContaining({ type: 'booking.checkout', booking_id: 1 })
      );
    });

    it('should return 400 when booking is not in checkin state', async () => {
      mockPoolQuery.mockResolvedValueOnce({
        rows: [{ id: 1, status: 'pendente' }],
      });

      const res = await request(app).patch('/bookings/1/checkout');

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Cannot check out');
    });

    it('should return 404 when booking not found', async () => {
      mockPoolQuery.mockResolvedValueOnce({ rows: [] });

      const res = await request(app).patch('/bookings/999/checkout');

      expect(res.status).toBe(404);
    });
  });

  // ==================== HEALTH CHECK ====================

  describe('GET /bookings/health', () => {
    it('should return healthy status', async () => {
      mockPoolQuery.mockResolvedValue({ rows: [{ '?column?': 1 }] });

      const res = await request(app).get('/bookings/health');

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('healthy');
      expect(res.body.service).toBe('booking-service');
    });

    it('should return 503 when database is down', async () => {
      mockPoolQuery.mockRejectedValue(new Error('Connection refused'));

      const res = await request(app).get('/bookings/health');

      expect(res.status).toBe(503);
      expect(res.body.status).toBe('unhealthy');
    });
  });

  // ==================== RESERVATION MAP ====================

  describe('GET /bookings/map', () => {
    it('should return reservation map', async () => {
      const mapData = [
        {
          id: 1,
          code: 'SA-12345',
          room_number: '101',
          guest_name: 'John Doe',
          checkin_date: '2025-01-10',
          checkout_date: '2025-01-15',
          status: 'confirmada',
          type_id: 'standard',
          room_type_name: 'Standard',
          floor: 1,
        },
      ];
      mockPoolQuery.mockResolvedValue({ rows: mapData });

      const res = await request(app)
        .get('/bookings/map')
        .query({ start_date: '2025-01-01', end_date: '2025-01-31' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].room_number).toBe('101');
    });

    it('should return 400 when dates are missing', async () => {
      const res = await request(app).get('/bookings/map');

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('start_date and end_date are required');
    });
  });
});
