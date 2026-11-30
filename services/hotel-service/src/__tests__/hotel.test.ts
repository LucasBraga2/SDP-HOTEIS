import request from 'supertest';
import { app } from '../index';

// Mock database
const mockQuery = jest.fn();
jest.mock('../database', () => ({
  getPool: () => ({
    query: mockQuery,
    end: jest.fn(),
  }),
  closePool: jest.fn(),
}));

// Mock redis
const mockGet = jest.fn();
const mockSetex = jest.fn();
const mockDel = jest.fn();
const mockPing = jest.fn();
const mockQuit = jest.fn();
jest.mock('../redis', () => ({
  getRedis: () => ({
    get: mockGet,
    setex: mockSetex,
    del: mockDel,
    ping: mockPing,
    quit: mockQuit,
  }),
  closeRedis: jest.fn(),
}));

// Mock logger to suppress output during tests
jest.mock('../logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

describe('Hotel Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // ==========================================
  // Health check
  // ==========================================
  describe('GET /hotels/health', () => {
    it('should return healthy status when all dependencies are connected', async () => {
      mockQuery.mockResolvedValue({ rowCount: 1 });
      mockPing.mockResolvedValue('PONG');

      const res = await request(app).get('/hotels/health');

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('healthy');
      expect(res.body.service).toBe('hotel-service');
      expect(res.body.dependencies.postgres).toBe('connected');
      expect(res.body.dependencies.redis).toBe('connected');
    });

    it('should return 503 when database is down', async () => {
      mockQuery.mockRejectedValue(new Error('Connection refused'));
      mockPing.mockResolvedValue('PONG');

      const res = await request(app).get('/hotels/health');

      expect(res.status).toBe(503);
      expect(res.body.status).toBe('unhealthy');
    });
  });

  // ==========================================
  // Room CRUD operations
  // ==========================================
  describe('GET /hotels/rooms', () => {
    const mockRooms = [
      {
        number: '101',
        type_id: 'std',
        floor: 1,
        active: true,
        type_name: 'Standard',
        capacity: 2,
        price_per_night: 320,
        description: 'Standard room',
        amenities: ['wifi', 'tv'],
      },
      {
        number: '201',
        type_id: 'fam',
        floor: 2,
        active: true,
        type_name: 'Familia',
        capacity: 4,
        price_per_night: 560,
        description: 'Family room',
        amenities: ['wifi', 'tv', 'minibar'],
      },
    ];

    it('should return rooms from database on cache miss', async () => {
      mockGet.mockResolvedValue(null);
      mockQuery.mockResolvedValue({ rows: mockRooms });
      mockSetex.mockResolvedValue('OK');

      const res = await request(app).get('/hotels/rooms');

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(mockRooms);
      expect(res.body.source).toBe('database');
      expect(mockSetex).toHaveBeenCalledWith('cache:rooms', 30, JSON.stringify(mockRooms));
    });

    it('should return rooms from cache on cache hit', async () => {
      mockGet.mockResolvedValue(JSON.stringify(mockRooms));

      const res = await request(app).get('/hotels/rooms');

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(mockRooms);
      expect(res.body.source).toBe('cache');
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('should return 500 on database error', async () => {
      mockGet.mockResolvedValue(null);
      mockQuery.mockRejectedValue(new Error('DB error'));

      const res = await request(app).get('/hotels/rooms');

      expect(res.status).toBe(500);
      expect(res.body.error).toBe('Failed to list rooms');
    });
  });

  describe('POST /hotels/rooms', () => {
    it('should create a new room successfully', async () => {
      const newRoom = { number: '301', type_id: 'std', floor: 3 };
      const createdRoom = { ...newRoom, active: true };

      mockQuery
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'std' }] }) // type check
        .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // room check
        .mockResolvedValueOnce({ rows: [createdRoom] }); // insert
      mockDel.mockResolvedValue(2);

      const res = await request(app).post('/hotels/rooms').send(newRoom);

      expect(res.status).toBe(201);
      expect(res.body.data).toEqual(createdRoom);
      expect(mockDel).toHaveBeenCalledWith('cache:rooms', 'cache:room_types');
    });

    it('should return 400 when required fields are missing', async () => {
      const res = await request(app).post('/hotels/rooms').send({ number: '301' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('required');
    });

    it('should return 400 when type_id does not exist', async () => {
      mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] }); // type check fails

      const res = await request(app)
        .post('/hotels/rooms')
        .send({ number: '301', type_id: 'invalid', floor: 3 });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('does not exist');
    });

    it('should return 409 when room number already exists', async () => {
      mockQuery
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'std' }] }) // type check
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ number: '101' }] }); // room exists

      const res = await request(app)
        .post('/hotels/rooms')
        .send({ number: '101', type_id: 'std', floor: 1 });

      expect(res.status).toBe(409);
      expect(res.body.error).toContain('already exists');
    });
  });

  describe('PATCH /hotels/rooms/:number', () => {
    it('should update room active status', async () => {
      const updatedRoom = { number: '101', type_id: 'std', floor: 1, active: false };
      mockQuery.mockResolvedValue({ rowCount: 1, rows: [updatedRoom] });
      mockDel.mockResolvedValue(2);

      const res = await request(app).patch('/hotels/rooms/101').send({ active: false });

      expect(res.status).toBe(200);
      expect(res.body.data.active).toBe(false);
      expect(mockDel).toHaveBeenCalledWith('cache:rooms', 'cache:room_types');
    });

    it('should return 404 when room does not exist', async () => {
      mockQuery.mockResolvedValue({ rowCount: 0, rows: [] });

      const res = await request(app).patch('/hotels/rooms/999').send({ active: false });

      expect(res.status).toBe(404);
    });

    it('should return 400 when active field is missing', async () => {
      const res = await request(app).patch('/hotels/rooms/101').send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('active');
    });
  });

  describe('DELETE /hotels/rooms/:number', () => {
    it('should delete a room successfully', async () => {
      mockQuery.mockResolvedValue({
        rowCount: 1,
        rows: [{ number: '101', type_id: 'std', floor: 1, active: true }],
      });
      mockDel.mockResolvedValue(2);

      const res = await request(app).delete('/hotels/rooms/101');

      expect(res.status).toBe(200);
      expect(res.body.message).toContain('deleted');
      expect(mockDel).toHaveBeenCalledWith('cache:rooms', 'cache:room_types');
    });

    it('should return 404 when room does not exist', async () => {
      mockQuery.mockResolvedValue({ rowCount: 0, rows: [] });

      const res = await request(app).delete('/hotels/rooms/999');

      expect(res.status).toBe(404);
    });
  });

  // ==========================================
  // Room types
  // ==========================================
  describe('GET /hotels/types', () => {
    const mockTypes = [
      { id: 'std', name: 'Standard', capacity: 2, price_per_night: 320, description: 'Standard room', amenities: ['wifi'] },
      { id: 'sup', name: 'Superior', capacity: 2, price_per_night: 420, description: 'Superior room', amenities: ['wifi', 'minibar'] },
      { id: 'fam', name: 'Familia', capacity: 4, price_per_night: 560, description: 'Family room', amenities: ['wifi', 'tv'] },
      { id: 'mst', name: 'Suite Master', capacity: 3, price_per_night: 780, description: 'Master suite', amenities: ['wifi', 'tv', 'jacuzzi'] },
    ];

    it('should return room types from database on cache miss', async () => {
      mockGet.mockResolvedValue(null);
      mockQuery.mockResolvedValue({ rows: mockTypes });
      mockSetex.mockResolvedValue('OK');

      const res = await request(app).get('/hotels/types');

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(mockTypes);
      expect(res.body.source).toBe('database');
      expect(mockSetex).toHaveBeenCalledWith('cache:room_types', 30, JSON.stringify(mockTypes));
    });

    it('should return room types from cache on cache hit', async () => {
      mockGet.mockResolvedValue(JSON.stringify(mockTypes));

      const res = await request(app).get('/hotels/types');

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(mockTypes);
      expect(res.body.source).toBe('cache');
      expect(mockQuery).not.toHaveBeenCalled();
    });
  });

  describe('PATCH /hotels/types/:id', () => {
    it('should update room type price', async () => {
      const updatedType = {
        id: 'std',
        name: 'Standard',
        capacity: 2,
        price_per_night: 350,
        description: 'Standard room',
        amenities: ['wifi'],
      };
      mockQuery.mockResolvedValue({ rowCount: 1, rows: [updatedType] });
      mockDel.mockResolvedValue(2);

      const res = await request(app).patch('/hotels/types/std').send({ price_per_night: 350 });

      expect(res.status).toBe(200);
      expect(res.body.data.price_per_night).toBe(350);
      expect(mockDel).toHaveBeenCalledWith('cache:rooms', 'cache:room_types');
    });

    it('should update room type capacity', async () => {
      const updatedType = {
        id: 'std',
        name: 'Standard',
        capacity: 3,
        price_per_night: 320,
        description: 'Standard room',
        amenities: ['wifi'],
      };
      mockQuery.mockResolvedValue({ rowCount: 1, rows: [updatedType] });
      mockDel.mockResolvedValue(2);

      const res = await request(app).patch('/hotels/types/std').send({ capacity: 3 });

      expect(res.status).toBe(200);
      expect(res.body.data.capacity).toBe(3);
    });

    it('should update both price and capacity', async () => {
      const updatedType = {
        id: 'sup',
        name: 'Superior',
        capacity: 3,
        price_per_night: 450,
        description: 'Superior room',
        amenities: ['wifi', 'minibar'],
      };
      mockQuery.mockResolvedValue({ rowCount: 1, rows: [updatedType] });
      mockDel.mockResolvedValue(2);

      const res = await request(app)
        .patch('/hotels/types/sup')
        .send({ price_per_night: 450, capacity: 3 });

      expect(res.status).toBe(200);
      expect(res.body.data.price_per_night).toBe(450);
      expect(res.body.data.capacity).toBe(3);
    });

    it('should return 400 when no fields are provided', async () => {
      const res = await request(app).patch('/hotels/types/std').send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('required');
    });

    it('should return 404 when room type does not exist', async () => {
      mockQuery.mockResolvedValue({ rowCount: 0, rows: [] });

      const res = await request(app).patch('/hotels/types/xyz').send({ price_per_night: 500 });

      expect(res.status).toBe(404);
    });
  });

  // ==========================================
  // Cache invalidation behavior
  // ==========================================
  describe('Cache invalidation', () => {
    it('should invalidate both cache keys when a room is created', async () => {
      mockQuery
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'std' }] })
        .mockResolvedValueOnce({ rowCount: 0, rows: [] })
        .mockResolvedValueOnce({ rows: [{ number: '301', type_id: 'std', floor: 3, active: true }] });
      mockDel.mockResolvedValue(2);

      await request(app).post('/hotels/rooms').send({ number: '301', type_id: 'std', floor: 3 });

      expect(mockDel).toHaveBeenCalledWith('cache:rooms', 'cache:room_types');
    });

    it('should invalidate both cache keys when a room is deleted', async () => {
      mockQuery.mockResolvedValue({ rowCount: 1, rows: [{ number: '101' }] });
      mockDel.mockResolvedValue(2);

      await request(app).delete('/hotels/rooms/101');

      expect(mockDel).toHaveBeenCalledWith('cache:rooms', 'cache:room_types');
    });

    it('should invalidate both cache keys when a room type is updated', async () => {
      mockQuery.mockResolvedValue({ rowCount: 1, rows: [{ id: 'std', price_per_night: 350 }] });
      mockDel.mockResolvedValue(2);

      await request(app).patch('/hotels/types/std').send({ price_per_night: 350 });

      expect(mockDel).toHaveBeenCalledWith('cache:rooms', 'cache:room_types');
    });
  });

  // ==========================================
  // Metrics endpoint
  // ==========================================
  describe('GET /metrics', () => {
    it('should return prometheus metrics', async () => {
      const res = await request(app).get('/metrics');

      expect(res.status).toBe(200);
      expect(res.text).toContain('http_request_duration_seconds');
    });
  });
});
