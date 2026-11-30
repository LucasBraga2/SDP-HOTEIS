export const config = {
  port: parseInt(process.env.API_GATEWAY_PORT || '4000'),
  jwt: {
    secret: process.env.JWT_SECRET || 'serra-azul-jwt-secret-key-2026',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
  },
  services: {
    auth: process.env.AUTH_SERVICE_URL || 'http://localhost:4001',
    hotel: process.env.HOTEL_SERVICE_URL || 'http://localhost:4002',
    booking: process.env.BOOKING_SERVICE_URL || 'http://localhost:4003',
    payment: process.env.PAYMENT_SERVICE_URL || 'http://localhost:4004',
  },
  rateLimit: {
    windowSeconds: parseInt(process.env.RATE_LIMIT_WINDOW || '60', 10),
    maxRequests: parseInt(process.env.RATE_LIMIT_MAX || '10000', 10),
  },
};
