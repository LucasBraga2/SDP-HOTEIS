import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { logger } from '../logger';

export interface AuthenticatedRequest extends Request {
  user?: Record<string, unknown>;
}

const PUBLIC_ROUTES: Array<{ method: string; pattern: RegExp }> = [
  { method: 'POST', pattern: /^\/api\/auth\/login$/ },
  { method: 'POST', pattern: /^\/api\/auth\/register$/ },
  { method: 'GET', pattern: /^\/api\/hotels(\/.*)?$/ },
  { method: 'GET', pattern: /^\/api\/bookings\/availability$/ },
  { method: 'POST', pattern: /^\/api\/bookings$/ },
  { method: 'GET', pattern: /^\/api\/bookings\/\d+$/ },
  { method: 'POST', pattern: /^\/api\/payments$/ },
  { method: 'GET', pattern: /^\/api\/payments\/\d+$/ },
  { method: 'GET', pattern: /^\/api\/[^/]+\/health$/ },
  { method: 'GET', pattern: /^\/health$/ },
  { method: 'GET', pattern: /^\/metrics$/ },
  { method: 'GET', pattern: /^\/api\/circuit-breakers$/ },
];

function isPublicRoute(method: string, path: string): boolean {
  const upperMethod = method.toUpperCase();
  return PUBLIC_ROUTES.some(
    (route) =>
      (route.method === upperMethod || (route.method === 'GET' && upperMethod === 'HEAD')) &&
      route.pattern.test(path)
  );
}

export function authMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (isPublicRoute(req.method, req.path)) {
    return next();
  }

  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Access denied. No token provided.' });
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, config.jwt.secret) as Record<
      string,
      unknown
    >;
    req.user = decoded;
    next();
  } catch (err) {
    logger.warn('Invalid JWT token', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    res.status(401).json({ error: 'Invalid or expired token.' });
  }
}
