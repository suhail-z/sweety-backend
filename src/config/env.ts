import 'dotenv/config';

function readUrl(name: string, value: string | undefined, protocols: string[]) {
  try {
    const url = new URL(value ?? '');
    if (protocols.includes(url.protocol) && url.hostname) return url;
  } catch {
    // Report the setting name without exposing its value.
  }
  throw new Error(`Set ${name} to a valid URL.`);
}

export function databaseUrl() {
  return readUrl('DATABASE_URL', process.env.DATABASE_URL, ['postgres:', 'postgresql:']).href;
}

export function serverConfig() {
  const environment = process.env.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(environment)) {
    throw new Error('NODE_ENV must be development, test, or production.');
  }

  const port = Number(process.env.PORT ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const origin = readUrl('CORS_ORIGIN', process.env.CORS_ORIGIN, ['http:', 'https:']);
  if (origin.href !== origin.origin + '/') {
    throw new Error('CORS_ORIGIN must contain only the UI origin.');
  }
  if (environment === 'production' && origin.protocol !== 'https:') {
    throw new Error('CORS_ORIGIN must use HTTPS in production.');
  }

  const jwtSecret = process.env.JWT_ACCESS_SECRET ?? '';
  if (Buffer.byteLength(jwtSecret) < 32) {
    throw new Error('JWT_ACCESS_SECRET must be at least 32 bytes.');
  }
  const development = environment === 'development';
  const allowedOrigins = new Set([origin.origin]);
  if (development && (origin.hostname === 'localhost' || origin.hostname === '127.0.0.1')) {
    const alias = new URL(origin);
    alias.hostname = origin.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
    allowedOrigins.add(alias.origin);
  }

  return { port, allowedOrigins, development, secureCookies: environment === 'production', jwtSecret };
}
