import { Router, Request, Response } from 'express';
import { getPool } from '../database';
import { getRedis } from '../redis';
import { logger } from '../logger';
import { REDIS_KEYS, CACHE_TTL_SECONDS } from '@shared/constants';
import { RoomWithType, RoomType } from '@shared/types';

const router = Router();

// GET /hotels/health - Health check
router.get('/health', async (_req: Request, res: Response) => {
  try {
    const pool = getPool();
    const redis = getRedis();

    const dbResult = await pool.query('SELECT 1');
    const redisResult = await redis.ping();

    res.json({
      status: 'healthy',
      service: 'hotel-service',
      timestamp: new Date().toISOString(),
      dependencies: {
        postgres: dbResult.rowCount === 1 ? 'connected' : 'error',
        redis: redisResult === 'PONG' ? 'connected' : 'error',
      },
    });
  } catch (error: any) {
    logger.error('Health check failed', { error: error.message });
    res.status(503).json({
      status: 'unhealthy',
      service: 'hotel-service',
      timestamp: new Date().toISOString(),
      error: error.message,
    });
  }
});

// GET /hotels/rooms - List all rooms with type info (cached)
router.get('/rooms', async (_req: Request, res: Response) => {
  try {
    const redis = getRedis();
    const cacheKey = REDIS_KEYS.ROOM_CACHE;

    // Check cache
    const cached = await redis.get(cacheKey);
    if (cached) {
      logger.debug('Cache hit for rooms');
      return res.json({ data: JSON.parse(cached), source: 'cache' });
    }

    logger.debug('Cache miss for rooms');
    const pool = getPool();
    const result = await pool.query<RoomWithType>(`
      SELECT
        r.number,
        r.type_id,
        r.floor,
        r.active,
        rt.name AS type_name,
        rt.capacity,
        rt.price_per_night,
        rt.description,
        rt.amenities
      FROM rooms r
      JOIN room_types rt ON r.type_id = rt.id
      ORDER BY r.number
    `);

    const rooms = result.rows;

    // Store in cache
    await redis.setex(cacheKey, CACHE_TTL_SECONDS, JSON.stringify(rooms));

    res.json({ data: rooms, source: 'database' });
  } catch (error: any) {
    logger.error('Error listing rooms', { error: error.message });
    res.status(500).json({ error: 'Failed to list rooms' });
  }
});

// POST /hotels/rooms - Create a room
router.post('/rooms', async (req: Request, res: Response) => {
  try {
    const { number, type_id, floor } = req.body;

    if (!number || !type_id || floor === undefined) {
      return res.status(400).json({ error: 'Fields number, type_id, and floor are required' });
    }

    const pool = getPool();

    // Validate type_id exists
    const typeCheck = await pool.query('SELECT id FROM room_types WHERE id = $1', [type_id]);
    if (typeCheck.rowCount === 0) {
      return res.status(400).json({ error: `Room type '${type_id}' does not exist` });
    }

    // Check if room number already exists
    const roomCheck = await pool.query('SELECT number FROM rooms WHERE number = $1', [number]);
    if (roomCheck.rowCount! > 0) {
      return res.status(409).json({ error: `Room '${number}' already exists` });
    }

    const result = await pool.query(
      'INSERT INTO rooms (number, type_id, floor, active) VALUES ($1, $2, $3, true) RETURNING *',
      [number, type_id, floor]
    );

    // Invalidate cache
    const redis = getRedis();
    await redis.del(REDIS_KEYS.ROOM_CACHE, REDIS_KEYS.ROOM_TYPES_CACHE);

    logger.info('Room created', { number, type_id, floor });
    res.status(201).json({ data: result.rows[0] });
  } catch (error: any) {
    logger.error('Error creating room', { error: error.message });
    res.status(500).json({ error: 'Failed to create room' });
  }
});

// PATCH /hotels/rooms/:number - Update room (active toggle)
router.patch('/rooms/:number', async (req: Request, res: Response) => {
  try {
    const { number } = req.params;
    const { active } = req.body;

    if (active === undefined) {
      return res.status(400).json({ error: 'Field active is required' });
    }

    const pool = getPool();
    const result = await pool.query(
      'UPDATE rooms SET active = $1 WHERE number = $2 RETURNING *',
      [active, number]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: `Room '${number}' not found` });
    }

    // Invalidate cache
    const redis = getRedis();
    await redis.del(REDIS_KEYS.ROOM_CACHE, REDIS_KEYS.ROOM_TYPES_CACHE);

    logger.info('Room updated', { number, active });
    res.json({ data: result.rows[0] });
  } catch (error: any) {
    logger.error('Error updating room', { error: error.message });
    res.status(500).json({ error: 'Failed to update room' });
  }
});

// DELETE /hotels/rooms/:number - Remove room
router.delete('/rooms/:number', async (req: Request, res: Response) => {
  try {
    const { number } = req.params;
    const pool = getPool();

    const result = await pool.query(
      'DELETE FROM rooms WHERE number = $1 RETURNING *',
      [number]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: `Room '${number}' not found` });
    }

    // Invalidate cache
    const redis = getRedis();
    await redis.del(REDIS_KEYS.ROOM_CACHE, REDIS_KEYS.ROOM_TYPES_CACHE);

    logger.info('Room deleted', { number });
    res.json({ message: `Room '${number}' deleted successfully` });
  } catch (error: any) {
    logger.error('Error deleting room', { error: error.message });
    res.status(500).json({ error: 'Failed to delete room' });
  }
});

// GET /hotels/types - List room types (cached)
router.get('/types', async (_req: Request, res: Response) => {
  try {
    const redis = getRedis();
    const cacheKey = REDIS_KEYS.ROOM_TYPES_CACHE;

    // Check cache
    const cached = await redis.get(cacheKey);
    if (cached) {
      logger.debug('Cache hit for room types');
      return res.json({ data: JSON.parse(cached), source: 'cache' });
    }

    logger.debug('Cache miss for room types');
    const pool = getPool();
    const result = await pool.query<RoomType>(
      'SELECT id, name, capacity, price_per_night, description, amenities FROM room_types ORDER BY price_per_night'
    );

    const types = result.rows;

    // Store in cache
    await redis.setex(cacheKey, CACHE_TTL_SECONDS, JSON.stringify(types));

    res.json({ data: types, source: 'database' });
  } catch (error: any) {
    logger.error('Error listing room types', { error: error.message });
    res.status(500).json({ error: 'Failed to list room types' });
  }
});

// PATCH /hotels/types/:id - Update room type (price, capacity)
router.patch('/types/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { price_per_night, capacity } = req.body;

    if (price_per_night === undefined && capacity === undefined) {
      return res.status(400).json({ error: 'At least one of price_per_night or capacity is required' });
    }

    const pool = getPool();

    // Build dynamic update query
    const setClauses: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (price_per_night !== undefined) {
      setClauses.push(`price_per_night = $${paramIndex++}`);
      values.push(price_per_night);
    }

    if (capacity !== undefined) {
      setClauses.push(`capacity = $${paramIndex++}`);
      values.push(capacity);
    }

    values.push(id);

    const result = await pool.query(
      `UPDATE room_types SET ${setClauses.join(', ')} WHERE id = $${paramIndex} RETURNING *`,
      values
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: `Room type '${id}' not found` });
    }

    // Invalidate cache
    const redis = getRedis();
    await redis.del(REDIS_KEYS.ROOM_CACHE, REDIS_KEYS.ROOM_TYPES_CACHE);

    logger.info('Room type updated', { id, price_per_night, capacity });
    res.json({ data: result.rows[0] });
  } catch (error: any) {
    logger.error('Error updating room type', { error: error.message });
    res.status(500).json({ error: 'Failed to update room type' });
  }
});

export default router;
