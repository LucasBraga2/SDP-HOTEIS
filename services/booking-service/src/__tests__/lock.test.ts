import { acquireLock, releaseLock } from '../lock';

// Mock ioredis
const mockSet = jest.fn();
const mockEval = jest.fn();

jest.mock('../redis', () => ({
  getRedis: () => ({
    set: mockSet,
    eval: mockEval,
  }),
}));

// Mock uuid to return predictable values
jest.mock('uuid', () => ({
  v4: () => 'test-uuid-1234-5678-abcd',
}));

// Mock shared constants
jest.mock('@shared/constants', () => ({
  LUA_UNLOCK_SCRIPT: `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `,
  REDIS_KEYS: {
    ROOM_LOCK: (roomNumber: string) => `lock:room:${roomNumber}`,
  },
  LOCK_TTL_SECONDS: 10,
}));

describe('Distributed Lock', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('acquireLock', () => {
    it('should return UUID when lock is acquired successfully', async () => {
      mockSet.mockResolvedValue('OK');

      const result = await acquireLock('101');

      expect(result).toBe('test-uuid-1234-5678-abcd');
      expect(mockSet).toHaveBeenCalledWith(
        'lock:room:101',
        'test-uuid-1234-5678-abcd',
        'EX',
        10,
        'NX'
      );
    });

    it('should return null when room is already locked', async () => {
      mockSet.mockResolvedValue(null);

      const result = await acquireLock('101');

      expect(result).toBeNull();
      expect(mockSet).toHaveBeenCalledWith(
        'lock:room:101',
        'test-uuid-1234-5678-abcd',
        'EX',
        10,
        'NX'
      );
    });

    it('should use custom TTL when provided', async () => {
      mockSet.mockResolvedValue('OK');

      await acquireLock('202', 30);

      expect(mockSet).toHaveBeenCalledWith(
        'lock:room:202',
        'test-uuid-1234-5678-abcd',
        'EX',
        30,
        'NX'
      );
    });

    it('should use lock key format lock:room:{roomNumber}', async () => {
      mockSet.mockResolvedValue('OK');

      await acquireLock('305');

      expect(mockSet).toHaveBeenCalledWith(
        'lock:room:305',
        expect.any(String),
        'EX',
        expect.any(Number),
        'NX'
      );
    });
  });

  describe('releaseLock', () => {
    it('should return true when lock is released with correct UUID', async () => {
      mockEval.mockResolvedValue(1);

      const result = await releaseLock('101', 'test-uuid-1234-5678-abcd');

      expect(result).toBe(true);
      expect(mockEval).toHaveBeenCalledWith(
        expect.stringContaining('redis.call("get", KEYS[1])'),
        1,
        'lock:room:101',
        'test-uuid-1234-5678-abcd'
      );
    });

    it('should return false when lock UUID does not match (Lua check)', async () => {
      mockEval.mockResolvedValue(0);

      const result = await releaseLock('101', 'wrong-uuid-value');

      expect(result).toBe(false);
      expect(mockEval).toHaveBeenCalledWith(
        expect.stringContaining('redis.call("get", KEYS[1])'),
        1,
        'lock:room:101',
        'wrong-uuid-value'
      );
    });

    it('should use Lua script that verifies UUID before deleting', async () => {
      mockEval.mockResolvedValue(1);

      await releaseLock('101', 'some-uuid');

      // Verify the Lua script is passed to eval
      const luaScript = mockEval.mock.calls[0][0];
      expect(luaScript).toContain('redis.call("get", KEYS[1]) == ARGV[1]');
      expect(luaScript).toContain('redis.call("del", KEYS[1])');
      expect(luaScript).toContain('return 0');
    });
  });

  describe('Lock TTL (expiry)', () => {
    it('should set lock with default TTL of 10 seconds', async () => {
      mockSet.mockResolvedValue('OK');

      await acquireLock('101');

      expect(mockSet).toHaveBeenCalledWith(
        'lock:room:101',
        expect.any(String),
        'EX',
        10,
        'NX'
      );
    });

    it('should set lock with custom TTL', async () => {
      mockSet.mockResolvedValue('OK');

      await acquireLock('101', 5);

      expect(mockSet).toHaveBeenCalledWith(
        'lock:room:101',
        expect.any(String),
        'EX',
        5,
        'NX'
      );
    });
  });
});
