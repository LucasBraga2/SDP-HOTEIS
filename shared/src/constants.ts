export const EXCHANGE_NAME = 'hotel.events';

export const QUEUES = {
  BOOKING_CREATED: 'booking.created',
  BOOKING_CHECKIN: 'booking.checkin',
  BOOKING_CHECKOUT: 'booking.checkout',
  BOOKING_CANCELLED: 'booking.cancelled',
  PAYMENT_CONFIRMED: 'payment.confirmed',
  PAYMENT_FAILED: 'payment.failed',
} as const;

export const ROUTING_KEYS = {
  BOOKING_CREATED: 'booking.created',
  BOOKING_CHECKIN: 'booking.checkin',
  BOOKING_CHECKOUT: 'booking.checkout',
  BOOKING_CANCELLED: 'booking.cancelled',
  PAYMENT_CONFIRMED: 'payment.confirmed',
  PAYMENT_FAILED: 'payment.failed',
} as const;

export const REDIS_KEYS = {
  ROOM_LOCK: (roomNumber: string) => `lock:room:${roomNumber}`,
  AVAILABILITY_CACHE: (checkin: string, checkout: string, guests: number) =>
    `availability:${checkin}:${checkout}:${guests}`,
  ROOM_CACHE: 'cache:rooms',
  ROOM_TYPES_CACHE: 'cache:room_types',
  RATE_LIMIT: (ip: string) => `ratelimit:${ip}`,
  SESSION: (userId: number) => `session:${userId}`,
} as const;

export const LOCK_TTL_SECONDS = 10;
export const CACHE_TTL_SECONDS = 30;
export const RATE_LIMIT_WINDOW_SECONDS = 60;
export const RATE_LIMIT_MAX_REQUESTS = 100;

export const BOOKING_CODE_PREFIX = 'SA';

export const LUA_UNLOCK_SCRIPT = `
  if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
  else
    return 0
  end
`;
