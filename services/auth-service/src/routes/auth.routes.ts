import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { config } from '../config';
import { getPool } from '../database';
import { getRedis } from '../redis';
import { logger } from '../logger';
import {
  authenticate,
  authorize,
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from '../middleware/auth.middleware';
import { RegisterDTO, LoginDTO, User, UserRole, AuthTokens } from '@shared/types';

const router = Router();

// ---------------------
// POST /auth/register
// ---------------------
router.post('/register', async (req: Request, res: Response) => {
  try {
    const { name, email, password } = req.body as RegisterDTO;

    if (!name || !email || !password) {
      res.status(400).json({ error: 'Name, email, and password are required' });
      return;
    }

    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' });
      return;
    }

    const pool = getPool();

    // Check duplicate email
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }

    // Hash password and insert
    const passwordHash = await bcrypt.hash(password, config.bcryptRounds);
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role, active)
       VALUES ($1, $2, $3, 'guest', true)
       RETURNING id, name, email, role, active, last_login, created_at`,
      [name, email, passwordHash]
    );

    const user = result.rows[0];

    // Generate tokens
    const tokenPayload = { userId: user.id, email: user.email, role: user.role as UserRole };
    const accessToken = generateAccessToken(tokenPayload);
    const refreshToken = generateRefreshToken(tokenPayload);

    // Store refresh token in Redis
    const redis = getRedis();
    await redis.set(
      `refresh:${user.id}`,
      refreshToken,
      'EX',
      config.jwt.refreshTtlSeconds
    );

    logger.info('User registered', { userId: user.id, email: user.email });

    const tokens: AuthTokens = { accessToken, refreshToken };
    res.status(201).json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        active: user.active,
        last_login: user.last_login,
      } as User,
      ...tokens,
    });
  } catch (err) {
    logger.error('Registration failed', { error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------
// POST /auth/login
// ---------------------
router.post('/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body as LoginDTO;

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }

    const pool = getPool();
    const result = await pool.query(
      'SELECT id, name, email, password_hash, role, active, last_login FROM users WHERE email = $1',
      [email]
    );

    if (result.rows.length === 0) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const user = result.rows[0];

    if (!user.active) {
      res.status(403).json({ error: 'Account is deactivated' });
      return;
    }

    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    // Update last_login
    await pool.query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);

    // Generate tokens
    const tokenPayload = { userId: user.id, email: user.email, role: user.role as UserRole };
    const accessToken = generateAccessToken(tokenPayload);
    const refreshToken = generateRefreshToken(tokenPayload);

    // Store refresh token in Redis
    const redis = getRedis();
    await redis.set(
      `refresh:${user.id}`,
      refreshToken,
      'EX',
      config.jwt.refreshTtlSeconds
    );

    logger.info('User logged in', { userId: user.id, email: user.email });

    const tokens: AuthTokens = { accessToken, refreshToken };
    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        active: user.active,
        last_login: user.last_login,
      } as User,
      ...tokens,
    });
  } catch (err) {
    logger.error('Login failed', { error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------
// POST /auth/refresh
// ---------------------
router.post('/refresh', async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      res.status(400).json({ error: 'Refresh token is required' });
      return;
    }

    // Verify the refresh token
    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch {
      res.status(401).json({ error: 'Invalid or expired refresh token' });
      return;
    }

    // Check if refresh token matches the one stored in Redis
    const redis = getRedis();
    const storedToken = await redis.get(`refresh:${decoded.userId}`);

    if (!storedToken || storedToken !== refreshToken) {
      res.status(401).json({ error: 'Refresh token has been revoked' });
      return;
    }

    // Verify user still exists and is active
    const pool = getPool();
    const result = await pool.query(
      'SELECT id, name, email, role, active FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (result.rows.length === 0 || !result.rows[0].active) {
      await redis.del(`refresh:${decoded.userId}`);
      res.status(401).json({ error: 'User not found or deactivated' });
      return;
    }

    const user = result.rows[0];

    // Generate new tokens
    const tokenPayload = { userId: user.id, email: user.email, role: user.role as UserRole };
    const newAccessToken = generateAccessToken(tokenPayload);
    const newRefreshToken = generateRefreshToken(tokenPayload);

    // Replace refresh token in Redis
    await redis.set(
      `refresh:${user.id}`,
      newRefreshToken,
      'EX',
      config.jwt.refreshTtlSeconds
    );

    logger.info('Tokens refreshed', { userId: user.id });

    const tokens: AuthTokens = { accessToken: newAccessToken, refreshToken: newRefreshToken };
    res.json(tokens);
  } catch (err) {
    logger.error('Token refresh failed', { error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------
// GET /auth/users (admin only)
// ---------------------
router.get('/users', authenticate, authorize('admin'), async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const result = await pool.query(
      'SELECT id, name, email, role, active, last_login, created_at FROM users ORDER BY id'
    );

    res.json(result.rows);
  } catch (err) {
    logger.error('Failed to list users', { error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------
// POST /auth/users (admin only - create/invite user)
// ---------------------
router.post('/users', authenticate, authorize('admin'), async (req: Request, res: Response) => {
  try {
    const { name, email, password, role } = req.body;

    if (!name || !email || !password || !role) {
      res.status(400).json({ error: 'Name, email, password, and role are required' });
      return;
    }

    const validRoles: UserRole[] = ['admin', 'recepcao', 'governanca', 'guest'];
    if (!validRoles.includes(role)) {
      res.status(400).json({ error: `Invalid role. Must be one of: ${validRoles.join(', ')}` });
      return;
    }

    const pool = getPool();

    // Check duplicate email
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, config.bcryptRounds);
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role, active)
       VALUES ($1, $2, $3, $4, true)
       RETURNING id, name, email, role, active, last_login, created_at`,
      [name, email, passwordHash, role]
    );

    logger.info('User created by admin', {
      createdUserId: result.rows[0].id,
      role,
      adminId: req.user?.userId,
    });

    res.status(201).json(result.rows[0]);
  } catch (err) {
    logger.error('Failed to create user', { error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------
// PATCH /auth/users/:id (admin only - activate/deactivate)
// ---------------------
router.patch('/users/:id', authenticate, authorize('admin'), async (req: Request, res: Response) => {
  try {
    const userId = parseInt(req.params.id, 10);

    if (isNaN(userId)) {
      res.status(400).json({ error: 'Invalid user ID' });
      return;
    }

    const { active, role, name } = req.body;
    const updates: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    if (typeof active === 'boolean') {
      updates.push(`active = $${paramIndex++}`);
      values.push(active);
    }

    if (role !== undefined) {
      const validRoles: UserRole[] = ['admin', 'recepcao', 'governanca', 'guest'];
      if (!validRoles.includes(role)) {
        res.status(400).json({ error: `Invalid role. Must be one of: ${validRoles.join(', ')}` });
        return;
      }
      updates.push(`role = $${paramIndex++}`);
      values.push(role);
    }

    if (name !== undefined) {
      updates.push(`name = $${paramIndex++}`);
      values.push(name);
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'No valid fields to update' });
      return;
    }

    values.push(userId);
    const pool = getPool();
    const result = await pool.query(
      `UPDATE users SET ${updates.join(', ')}
       WHERE id = $${paramIndex}
       RETURNING id, name, email, role, active, last_login, created_at`,
      values
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    // If user was deactivated, remove their refresh token
    if (active === false) {
      const redis = getRedis();
      await redis.del(`refresh:${userId}`);
    }

    logger.info('User updated by admin', {
      updatedUserId: userId,
      adminId: req.user?.userId,
      changes: req.body,
    });

    res.json(result.rows[0]);
  } catch (err) {
    logger.error('Failed to update user', { error: (err as Error).message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------
// GET /auth/health
// ---------------------
router.get('/health', async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    await pool.query('SELECT 1');

    const redis = getRedis();
    await redis.ping();

    res.json({
      status: 'healthy',
      service: 'auth-service',
      timestamp: new Date().toISOString(),
      dependencies: {
        database: 'connected',
        redis: 'connected',
      },
    });
  } catch (err) {
    res.status(503).json({
      status: 'unhealthy',
      service: 'auth-service',
      timestamp: new Date().toISOString(),
      error: (err as Error).message,
    });
  }
});

export default router;
