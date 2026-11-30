export const config = {
  port: parseInt(process.env.HOTEL_SERVICE_PORT || '4002'),
  postgres: {
    host: process.env.POSTGRES_HOST || 'localhost',
    port: parseInt(process.env.POSTGRES_PORT || '5432'),
    database: process.env.POSTGRES_DB || 'hotel_reservation',
    user: process.env.POSTGRES_USER || 'hotel_admin',
    password: process.env.POSTGRES_PASSWORD || 'hotel_secret_2026',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
  },
};
