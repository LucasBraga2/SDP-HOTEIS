import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from '../config';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from '../middleware/auth.middleware';

// ----- Mocks -----

// Mock pg Pool
const mockQuery = jest.fn();
jest.mock('pg', () => {
  return {
    Pool: jest.fn().mockImplementation(() => ({
      query: mockQuery,
      on: jest.fn(),
      end: jest.fn(),
    })),
  };
});

// Mock ioredis
const mockRedisGet = jest.fn();
const mockRedisSet = jest.fn();
const mockRedisDel = jest.fn();
const mockRedisPing = jest.fn().mockResolvedValue('PONG');
const mockRedisQuit = jest.fn();

jest.mock('ioredis', () => {
  return jest.fn().mockImplementation(() => ({
    get: mockRedisGet,
    set: mockRedisSet,
    del: mockRedisDel,
    ping: mockRedisPing,
    quit: mockRedisQuit,
    on: jest.fn(),
    connect: jest.fn(),
  }));
});

// Import app after mocks are set up
import { app } from '../index';

// ----- Helpers -----

const testUser = {
  id: 1,
  name: 'Test User',
  email: 'test@example.com',
  password: 'password123',
  password_hash: '',
  role: 'guest' as const,
  active: true,
  last_login: null,
  created_at: new Date().toISOString(),
};

const adminUser = {
  id: 2,
  name: 'Admin User',
  email: 'admin@example.com',
  password: 'admin123',
  password_hash: '',
  role: 'admin' as const,
  active: true,
  last_login: null,
  created_at: new Date().toISOString(),
};

beforeAll(async () => {
  testUser.password_hash = await bcrypt.hash(testUser.password, 4);
  adminUser.password_hash = await bcrypt.hash(adminUser.password, 4);
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRedisSet.mockResolvedValue('OK');
  mockRedisDel.mockResolvedValue(1);
});

// ===========================
// Unit Tests: JWT
// ===========================
describe('JWT Token Generation and Validation', () => {
  const payload = { userId: 1, email: 'test@example.com', role: 'guest' as const };

  test('should generate a valid access token', () => {
    const token = generateAccessToken(payload);
    expect(token).toBeDefined();
    expect(typeof token).toBe('string');

    const decoded = jwt.verify(token, config.jwt.accessSecret) as any;
    expect(decoded.userId).toBe(payload.userId);
    expect(decoded.email).toBe(payload.email);
    expect(decoded.role).toBe(payload.role);
  });

  test('should generate a valid refresh token', () => {
    const token = generateRefreshToken(payload);
    expect(token).toBeDefined();

    const decoded = jwt.verify(token, config.jwt.refreshSecret) as any;
    expect(decoded.userId).toBe(payload.userId);
    expect(decoded.email).toBe(payload.email);
    expect(decoded.role).toBe(payload.role);
  });

  test('should verify a valid access token', () => {
    const token = generateAccessToken(payload);
    const decoded = verifyAccessToken(token);
    expect(decoded.userId).toBe(payload.userId);
    expect(decoded.email).toBe(payload.email);
    expect(decoded.role).toBe(payload.role);
  });

  test('should verify a valid refresh token', () => {
    const token = generateRefreshToken(payload);
    const decoded = verifyRefreshToken(token);
    expect(decoded.userId).toBe(payload.userId);
  });

  test('should throw on invalid access token', () => {
    expect(() => verifyAccessToken('invalid-token')).toThrow();
  });

  test('should throw on expired access token', () => {
    const token = jwt.sign(payload, config.jwt.accessSecret, { expiresIn: '0s' });
    expect(() => verifyAccessToken(token)).toThrow();
  });

  test('should not verify access token with refresh secret', () => {
    const token = generateRefreshToken(payload);
    expect(() => verifyAccessToken(token)).toThrow();
  });
});

// ===========================
// Integration Tests: Endpoints
// ===========================
describe('POST /auth/register', () => {
  test('should register a new guest user', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // check duplicate
      .mockResolvedValueOnce({
        rows: [{
          id: 10,
          name: 'New User',
          email: 'new@example.com',
          role: 'guest',
          active: true,
          last_login: null,
          created_at: new Date().toISOString(),
        }],
      });

    const res = await request(app)
      .post('/auth/register')
      .send({ name: 'New User', email: 'new@example.com', password: 'password123' });

    expect(res.status).toBe(201);
    expect(res.body.user).toBeDefined();
    expect(res.body.user.email).toBe('new@example.com');
    expect(res.body.user.role).toBe('guest');
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
  });

  test('should reject registration with duplicate email', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 1 }] }); // duplicate found

    const res = await request(app)
      .post('/auth/register')
      .send({ name: 'Dup User', email: 'existing@example.com', password: 'password123' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Email already registered');
  });

  test('should reject registration with missing fields', async () => {
    const res = await request(app)
      .post('/auth/register')
      .send({ email: 'no-name@example.com' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('required');
  });

  test('should reject registration with short password', async () => {
    const res = await request(app)
      .post('/auth/register')
      .send({ name: 'Short', email: 'short@example.com', password: '123' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('6 characters');
  });
});

describe('POST /auth/login', () => {
  test('should login with valid credentials', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{
          id: testUser.id,
          name: testUser.name,
          email: testUser.email,
          password_hash: testUser.password_hash,
          role: testUser.role,
          active: true,
          last_login: null,
        }],
      })
      .mockResolvedValueOnce({ rows: [] }); // update last_login

    const res = await request(app)
      .post('/auth/login')
      .send({ email: testUser.email, password: testUser.password });

    expect(res.status).toBe(200);
    expect(res.body.user).toBeDefined();
    expect(res.body.user.email).toBe(testUser.email);
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
  });

  test('should reject login with wrong password', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: testUser.id,
        name: testUser.name,
        email: testUser.email,
        password_hash: testUser.password_hash,
        role: testUser.role,
        active: true,
        last_login: null,
      }],
    });

    const res = await request(app)
      .post('/auth/login')
      .send({ email: testUser.email, password: 'wrongpassword' });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Invalid credentials');
  });

  test('should reject login with non-existent email', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: 'password123' });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Invalid credentials');
  });

  test('should reject login for deactivated user', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: testUser.id,
        name: testUser.name,
        email: testUser.email,
        password_hash: testUser.password_hash,
        role: testUser.role,
        active: false,
        last_login: null,
      }],
    });

    const res = await request(app)
      .post('/auth/login')
      .send({ email: testUser.email, password: testUser.password });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Account is deactivated');
  });

  test('should reject login with missing fields', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'test@example.com' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('required');
  });
});

describe('POST /auth/refresh', () => {
  test('should refresh tokens with valid refresh token', async () => {
    const tokenPayload = { userId: testUser.id, email: testUser.email, role: testUser.role };
    const refreshToken = generateRefreshToken(tokenPayload);

    mockRedisGet.mockResolvedValueOnce(refreshToken);
    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: testUser.id,
        name: testUser.name,
        email: testUser.email,
        role: testUser.role,
        active: true,
      }],
    });

    const res = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
  });

  test('should reject refresh with invalid token', async () => {
    const res = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: 'invalid-token' });

    expect(res.status).toBe(401);
    expect(res.body.error).toContain('Invalid');
  });

  test('should reject refresh with revoked token', async () => {
    const tokenPayload = { userId: testUser.id, email: testUser.email, role: testUser.role };
    const refreshToken = generateRefreshToken(tokenPayload);

    mockRedisGet.mockResolvedValueOnce(null); // token not in Redis

    const res = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken });

    expect(res.status).toBe(401);
    expect(res.body.error).toContain('revoked');
  });

  test('should reject refresh with missing token', async () => {
    const res = await request(app)
      .post('/auth/refresh')
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('required');
  });
});

describe('GET /auth/users (admin only)', () => {
  test('should list users for admin', async () => {
    const adminToken = generateAccessToken({
      userId: adminUser.id,
      email: adminUser.email,
      role: 'admin',
    });

    mockQuery.mockResolvedValueOnce({
      rows: [
        { id: 1, name: 'User 1', email: 'u1@example.com', role: 'admin', active: true, last_login: null },
        { id: 2, name: 'User 2', email: 'u2@example.com', role: 'guest', active: true, last_login: null },
      ],
    });

    const res = await request(app)
      .get('/auth/users')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(2);
  });

  test('should reject non-admin users', async () => {
    const guestToken = generateAccessToken({
      userId: testUser.id,
      email: testUser.email,
      role: 'guest',
    });

    const res = await request(app)
      .get('/auth/users')
      .set('Authorization', `Bearer ${guestToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Insufficient permissions');
  });

  test('should reject unauthenticated requests', async () => {
    const res = await request(app).get('/auth/users');

    expect(res.status).toBe(401);
    expect(res.body.error).toContain('token required');
  });

  test('should reject recepcao role', async () => {
    const recepcaoToken = generateAccessToken({
      userId: 3,
      email: 'recepcao@example.com',
      role: 'recepcao',
    });

    const res = await request(app)
      .get('/auth/users')
      .set('Authorization', `Bearer ${recepcaoToken}`);

    expect(res.status).toBe(403);
  });
});

describe('POST /auth/users (admin only)', () => {
  test('should create a user as admin', async () => {
    const adminToken = generateAccessToken({
      userId: adminUser.id,
      email: adminUser.email,
      role: 'admin',
    });

    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // no duplicate
      .mockResolvedValueOnce({
        rows: [{
          id: 5,
          name: 'Staff Member',
          email: 'staff@hotel.com',
          role: 'recepcao',
          active: true,
          last_login: null,
          created_at: new Date().toISOString(),
        }],
      });

    const res = await request(app)
      .post('/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Staff Member',
        email: 'staff@hotel.com',
        password: 'staffpass123',
        role: 'recepcao',
      });

    expect(res.status).toBe(201);
    expect(res.body.role).toBe('recepcao');
  });

  test('should reject invalid role', async () => {
    const adminToken = generateAccessToken({
      userId: adminUser.id,
      email: adminUser.email,
      role: 'admin',
    });

    const res = await request(app)
      .post('/auth/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Bad Role',
        email: 'bad@hotel.com',
        password: 'password123',
        role: 'superadmin',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Invalid role');
  });
});

describe('PATCH /auth/users/:id (admin only)', () => {
  test('should deactivate a user as admin', async () => {
    const adminToken = generateAccessToken({
      userId: adminUser.id,
      email: adminUser.email,
      role: 'admin',
    });

    mockQuery.mockResolvedValueOnce({
      rows: [{
        id: 3,
        name: 'Some User',
        email: 'some@example.com',
        role: 'guest',
        active: false,
        last_login: null,
        created_at: new Date().toISOString(),
      }],
    });

    const res = await request(app)
      .patch('/auth/users/3')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ active: false });

    expect(res.status).toBe(200);
    expect(res.body.active).toBe(false);
    expect(mockRedisDel).toHaveBeenCalledWith('refresh:3');
  });

  test('should return 404 for non-existent user', async () => {
    const adminToken = generateAccessToken({
      userId: adminUser.id,
      email: adminUser.email,
      role: 'admin',
    });

    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .patch('/auth/users/999')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ active: false });

    expect(res.status).toBe(404);
  });

  test('should reject with no valid fields', async () => {
    const adminToken = generateAccessToken({
      userId: adminUser.id,
      email: adminUser.email,
      role: 'admin',
    });

    const res = await request(app)
      .patch('/auth/users/3')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('No valid fields');
  });
});

describe('GET /auth/health', () => {
  test('should return healthy status', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });
    mockRedisPing.mockResolvedValueOnce('PONG');

    const res = await request(app).get('/auth/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.service).toBe('auth-service');
    expect(res.body.dependencies.database).toBe('connected');
    expect(res.body.dependencies.redis).toBe('connected');
  });

  test('should return unhealthy when database is down', async () => {
    mockQuery.mockRejectedValueOnce(new Error('Connection refused'));

    const res = await request(app).get('/auth/health');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('unhealthy');
  });
});

describe('Role-based access control', () => {
  test('governanca role should not access admin endpoints', async () => {
    const govToken = generateAccessToken({
      userId: 10,
      email: 'gov@hotel.com',
      role: 'governanca',
    });

    const res = await request(app)
      .get('/auth/users')
      .set('Authorization', `Bearer ${govToken}`);

    expect(res.status).toBe(403);
  });

  test('expired token should be rejected', async () => {
    const token = jwt.sign(
      { userId: 1, email: 'test@example.com', role: 'admin' },
      config.jwt.accessSecret,
      { expiresIn: '0s' }
    );

    const res = await request(app)
      .get('/auth/users')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(401);
    expect(res.body.error).toContain('Invalid or expired');
  });

  test('malformed authorization header should be rejected', async () => {
    const res = await request(app)
      .get('/auth/users')
      .set('Authorization', 'NotBearer sometoken');

    expect(res.status).toBe(401);
  });
});
