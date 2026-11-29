import { parse } from 'cookie';
import type { RequestHandler } from 'express';
import type { UserRole } from '../types/user';
import type { Pool } from 'pg';
import { createAuthService } from './service';

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; role: UserRole };
    }
  }
}

export const accessCookie = 'sweety_access';

export function requireAuth(pool: Pool, secret: string): RequestHandler {
  const auth = createAuthService(pool, secret);
  return async (req, _res, next) => {
    const authorization = req.get('Authorization');
    const token = authorization === undefined
      ? parse(req.headers.cookie ?? '')[accessCookie]
      : /^Bearer (\S+)$/i.exec(authorization)?.[1];
    const { id, role } = await auth.me(token);
    req.user = { id, role };
    next();
  };
}
