import { logger } from './logger';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  failureThreshold: number;   // failures to trip the breaker
  resetTimeoutMs: number;     // time in OPEN before trying HALF_OPEN
  halfOpenMaxAttempts: number; // successes in HALF_OPEN to close
}

const DEFAULT_OPTIONS: CircuitBreakerOptions = {
  failureThreshold: 5,
  resetTimeoutMs: 30_000,
  halfOpenMaxAttempts: 2,
};

export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private failureCount = 0;
  private successCount = 0;
  private lastFailureTime = 0;
  private readonly serviceName: string;
  private readonly options: CircuitBreakerOptions;

  constructor(serviceName: string, options?: Partial<CircuitBreakerOptions>) {
    this.serviceName = serviceName;
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  getState(): CircuitState {
    if (this.state === 'OPEN') {
      const elapsed = Date.now() - this.lastFailureTime;
      if (elapsed >= this.options.resetTimeoutMs) {
        this.state = 'HALF_OPEN';
        this.successCount = 0;
        logger.info(`Circuit breaker HALF_OPEN for ${this.serviceName}`, {
          elapsed_ms: elapsed,
        });
      }
    }
    return this.state;
  }

  isRequestAllowed(): boolean {
    const current = this.getState();
    return current !== 'OPEN';
  }

  recordSuccess(): void {
    if (this.state === 'HALF_OPEN') {
      this.successCount++;
      if (this.successCount >= this.options.halfOpenMaxAttempts) {
        this.state = 'CLOSED';
        this.failureCount = 0;
        this.successCount = 0;
        logger.info(`Circuit breaker CLOSED for ${this.serviceName} (recovered)`);
      }
    } else if (this.state === 'CLOSED') {
      this.failureCount = 0;
    }
  }

  recordFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();

    if (this.state === 'HALF_OPEN') {
      this.state = 'OPEN';
      logger.warn(`Circuit breaker OPEN for ${this.serviceName} (half-open test failed)`, {
        failure_count: this.failureCount,
      });
    } else if (this.failureCount >= this.options.failureThreshold) {
      this.state = 'OPEN';
      logger.warn(`Circuit breaker OPEN for ${this.serviceName}`, {
        failure_count: this.failureCount,
        threshold: this.options.failureThreshold,
      });
    }
  }

  reset(): void {
    this.state = 'CLOSED';
    this.failureCount = 0;
    this.successCount = 0;
    logger.info(`Circuit breaker RESET for ${this.serviceName}`);
  }

  getStats() {
    return {
      service: this.serviceName,
      state: this.getState(),
      failures: this.failureCount,
      successes: this.successCount,
      last_failure: this.lastFailureTime ? new Date(this.lastFailureTime).toISOString() : null,
    };
  }
}

// Registry of circuit breakers per service
const breakers = new Map<string, CircuitBreaker>();

export function getCircuitBreaker(serviceName: string): CircuitBreaker {
  let cb = breakers.get(serviceName);
  if (!cb) {
    cb = new CircuitBreaker(serviceName);
    breakers.set(serviceName, cb);
  }
  return cb;
}

export function getAllCircuitBreakerStats() {
  return Array.from(breakers.values()).map((cb) => cb.getStats());
}
