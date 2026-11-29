import type { RequestHandler } from 'express';
import { HttpError } from '../auth/http-error';
import type { UserRole } from '../types/user';

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Authentication required.'));
    if (!roles.includes(req.user.role)) {
      return next(new HttpError(403, "You don't have access to this resource."));
    }
    next();
  };
}

export const requireDoctor = requireRole('DOCTOR');
export const requirePatient = requireRole('PATIENT');
