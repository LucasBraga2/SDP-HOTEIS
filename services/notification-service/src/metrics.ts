import client from 'prom-client';

// Collect default metrics (CPU, memory, etc.)
client.collectDefaultMetrics();

export const eventsProcessedTotal = new client.Counter({
  name: 'events_processed_total',
  help: 'Total number of events processed by the notification service',
  labelNames: ['event_type'] as const,
});

export const register = client.register;
