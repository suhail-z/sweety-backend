import type { ErrorRequestHandler } from 'express';
import { HttpError } from '../auth/http-error';
import { ReadingError, ReadingNotFound } from '../modules/glucose-readings/glucose-readings.errors';

const statusCodes: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'AUTHENTICATION_REQUIRED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  413: 'PAYLOAD_TOO_LARGE',
  500: 'INTERNAL_ERROR',
  503: 'SERVICE_UNAVAILABLE',
};

export const handleError: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);

  const readingsApi = res.locals.readingsApi === true;
  const doctorApi = res.locals.doctorApi === true;
  const reportsApi = res.locals.reportsApi === true;
  const send = (status: number, message: string, code = statusCodes[status], field?: string) => {
    res.status(status).json(readingsApi || reportsApi || doctorApi ? { error: { code, message, field } } : { message, ...(field ? { field, code } : {}) });
  };

  if (error instanceof ReadingError) {
    send(error.status, error.message, error.code, error.field);
  } else if (error instanceof HttpError) {
    send(error.status, error.message, error.code ?? (doctorApi && error.status === 401 ? 'UNAUTHORIZED' : undefined), error.field);
  } else if (error?.type === 'entity.parse.failed') {
    send(400, 'Invalid JSON body.');
  } else if (error?.type === 'entity.too.large') {
    send(413, 'Request body is too large.');
  } else if (doctorApi && error instanceof URIError) {
    send(404, 'Patient not found.', 'PATIENT_NOT_FOUND');
  } else if (readingsApi && error instanceof URIError) {
    const missing = new ReadingNotFound();
    send(missing.status, missing.message, missing.code);
  } else if (readingsApi && (error?.type === 'charset.unsupported' || error?.type === 'encoding.unsupported')) {
    send(415, 'Unsupported request body encoding.', 'UNSUPPORTED_MEDIA_TYPE');
  } else {
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]{2,32}$/.test(error.code)
      ? error.code : undefined;
    const context = { method: req.method, route: req.route?.path, code };
    const unavailable = reportsApi ? 'Reports are temporarily unavailable.' : readingsApi
      ? 'Reading services are temporarily unavailable.'
      : 'Account services are temporarily unavailable.';
    if (code === '42P01' || code === '42703') {
      console.error('Database schema is incomplete. Run npm run migrate.', context);
      send(503, unavailable);
      return;
    }
    if (code && (/^08[0-9A-Z]{3}$/.test(code)
      || ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', '57P01', '57P03'].includes(code))) {
      console.error('Database connection failed. Check PostgreSQL and DATABASE_URL.', context);
      send(503, unavailable);
      return;
    }
    console.error('API request failed.', context);
    send(500, 'Something went wrong. Please try again.');
  }
};
