import request from 'supertest';
import express, { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';

// Mock ioredis
jest.mock('ioredis', () => {
  const mRedis = {
    connect: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn(),
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
    on: jest.fn(),
    status: 'ready',
  };
  return jest.fn(() => mRedis);
});

// Mock http-proxy-middleware
jest.mock('http-proxy-middleware', () => ({
  createProxyMiddleware: jest.fn(
    () => (_req: Request, res: Response, _next: NextFunction) => {
      res.status(200).json({ proxied: true });
    }
  ),
}));

import { authMiddleware, AuthenticatedRequest } from '../middleware/auth.middleware';
import { rateLimitMiddleware } from '../middleware/rate-limit.middleware';

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use(rateLimitMiddleware);
  app.use(authMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'api-gateway' });
  });

  // Public routes
  app.post('/api/auth/login', (_req, res) => {
    res.json({ message: 'login' });
  });
  app.post('/api/auth/register', (_req, res) => {
    res.json({ message: 'register' });
  });
  app.get('/api/hotels', (_req, res) => {
    res.json({ message: 'hotels list' });
  });
  app.get('/api/hotels/:id', (_req, res) => {
    res.json({ message: 'hotel detail' });
  });
  app.get('/api/bookings/availability', (_req, res) => {
    res.json({ message: 'availability' });
  });
  app.get('/api/auth/health', (_req, res) => {
    res.json({ message: 'auth health' });
  });

  // Protected routes
  app.post('/api/bookings', (req: AuthenticatedRequest, res) => {
    res.json({ message: 'booking created', user: req.user });
  });
  app.post('/api/payments', (req: AuthenticatedRequest, res) => {
    res.json({ message: 'payment processed', user: req.user });
  });
  app.get('/api/bookings/my', (req: AuthenticatedRequest, res) => {
    res.json({ message: 'my bookings', user: req.user });
  });

  return app;
}

describe('API Gateway', () => {
  let app: express.Express;

  beforeEach(() => {
    jest.clearAllMocks();
    // Reset incr mock to default (within limit)
    const Redis = require('ioredis');
    const mockRedisInstance = new Redis();
    mockRedisInstance.incr.mockResolvedValue(1);
    app = createTestApp();
  });

  describe('Health Endpoint', () => {
    it('should return 200 with status ok', async () => {
      // Ensure incr returns within limit
      const Redis = require('ioredis');
      const mockRedisInstance = new Redis();
      mockRedisInstance.incr.mockResolvedValue(1);

      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.service).toBe('api-gateway');
    });
  });

  describe('Public Routes (no auth required)', () => {
    it('should allow POST /api/auth/login without token', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: 'user@test.com',
        password: 'password',
      });
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('login');
    });

    it('should allow POST /api/auth/register without token', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Test User',
        email: 'user@test.com',
        password: 'password',
      });
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('register');
    });

    it('should allow GET /api/hotels without token', async () => {
      const res = await request(app).get('/api/hotels');
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('hotels list');
    });

    it('should allow GET /api/hotels/:id without token', async () => {
      const res = await request(app).get('/api/hotels/123');
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('hotel detail');
    });

    it('should allow GET /api/bookings/availability without token', async () => {
      const res = await request(app).get('/api/bookings/availability');
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('availability');
    });

    it('should allow GET /api/*/health without token', async () => {
      const res = await request(app).get('/api/auth/health');
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('auth health');
    });
  });

  describe('Protected Routes (auth required)', () => {
    it('should return 401 for POST /api/bookings without token', async () => {
      const res = await request(app).post('/api/bookings').send({
        hotelId: '123',
      });
      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Access denied. No token provided.');
    });

    it('should return 401 for POST /api/payments without token', async () => {
      const res = await request(app).post('/api/payments').send({
        amount: 100,
      });
      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Access denied. No token provided.');
    });

    it('should return 401 with invalid JWT', async () => {
      const res = await request(app)
        .post('/api/bookings')
        .set('Authorization', 'Bearer invalid.token.here')
        .send({ hotelId: '123' });
      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Invalid or expired token.');
    });

    it('should pass through with valid JWT', async () => {
      const payload = { userId: 'user-1', email: 'test@test.com', role: 'guest' };
      const token = jwt.sign(payload, config.jwt.secret, { expiresIn: '1h' });

      const res = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send({ hotelId: '123' });

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('booking created');
      expect(res.body.user).toBeDefined();
      expect(res.body.user.userId).toBe('user-1');
      expect(res.body.user.email).toBe('test@test.com');
    });

    it('should return 401 with expired JWT', async () => {
      const payload = { userId: 'user-1', email: 'test@test.com' };
      const token = jwt.sign(payload, config.jwt.secret, { expiresIn: '-1h' });

      const res = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send({ hotelId: '123' });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Invalid or expired token.');
    });

    it('should return 401 with wrong secret JWT', async () => {
      const payload = { userId: 'user-1', email: 'test@test.com' };
      const token = jwt.sign(payload, 'wrong-secret', { expiresIn: '1h' });

      const res = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send({ hotelId: '123' });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Invalid or expired token.');
    });
  });

  describe('Rate Limiting', () => {
    it('should return 429 when rate limit is exceeded', async () => {
      // Get the mocked Redis instance
      const Redis = require('ioredis');
      const mockRedisInstance = new Redis();

      // Simulate exceeding the rate limit
      mockRedisInstance.incr.mockResolvedValue(config.rateLimit.maxRequests + 1);

      const res = await request(app).get('/health');
      expect(res.status).toBe(429);
      expect(res.body.error).toBe('Too many requests. Please try again later.');
    });

    it('should include rate limit headers', async () => {
      const Redis = require('ioredis');
      const mockRedisInstance = new Redis();
      mockRedisInstance.incr.mockResolvedValue(1);

      const res = await request(app).get('/health');
      expect(res.headers['x-ratelimit-limit']).toBe(
        String(config.rateLimit.maxRequests)
      );
      expect(res.headers['x-ratelimit-remaining']).toBeDefined();
    });

    it('should allow requests within rate limit', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(parseInt(res.headers['x-ratelimit-remaining'])).toBeLessThanOrEqual(
        config.rateLimit.maxRequests
      );
    });
  });
});
