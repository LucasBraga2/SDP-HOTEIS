export const config = {
  port: parseInt(process.env.PAYMENT_SERVICE_PORT || '4004'),
  postgres: {
    host: process.env.POSTGRES_HOST || 'localhost',
    port: parseInt(process.env.POSTGRES_PORT || '5432'),
    database: process.env.POSTGRES_DB || 'hotel_reservation',
    user: process.env.POSTGRES_USER || 'hotel_admin',
    password: process.env.POSTGRES_PASSWORD || 'hotel_secret_2026',
  },
  rabbitmq: {
    url: process.env.RABBITMQ_URL || `amqp://${process.env.RABBITMQ_USER || 'guest'}:${process.env.RABBITMQ_PASSWORD || 'guest'}@${process.env.RABBITMQ_HOST || 'localhost'}:${process.env.RABBITMQ_PORT || '5672'}`,
  },
};
