import { v4 as uuidv4 } from 'uuid';
import { getRedis } from './redis';
import { logger } from './logger';
import { LUA_UNLOCK_SCRIPT, REDIS_KEYS, LOCK_TTL_SECONDS } from '@shared/constants';

export type LockResult =
  | { acquired: true; value: string }
  | { acquired: false; reason: 'busy' }       // another process holds the lock
  | { acquired: false; reason: 'unavailable' }; // Redis is down

export async function acquireLock(roomNumber: string, ttlSeconds: number = LOCK_TTL_SECONDS): Promise<LockResult> {
  try {
    const redis = getRedis();
    const lockKey = REDIS_KEYS.ROOM_LOCK(roomNumber);
    const lockValue = uuidv4();

    const result = await redis.set(lockKey, lockValue, 'EX', ttlSeconds, 'NX');
    if (result === 'OK') {
      return { acquired: true, value: lockValue };
    }
    return { acquired: false, reason: 'busy' };
  } catch (err) {
    logger.error('Redis unavailable during lock acquisition', {
      room: roomNumber,
      error: err instanceof Error ? err.message : String(err),
    });
    return { acquired: false, reason: 'unavailable' };
  }
}

export async function releaseLock(roomNumber: string, lockValue: string): Promise<boolean> {
  try {
    const redis = getRedis();
    const lockKey = REDIS_KEYS.ROOM_LOCK(roomNumber);

    const result = await redis.eval(LUA_UNLOCK_SCRIPT, 1, lockKey, lockValue);
    return result === 1;
  } catch (err) {
    logger.error('Redis unavailable during lock release', {
      room: roomNumber,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}
