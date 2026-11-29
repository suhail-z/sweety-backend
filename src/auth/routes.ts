import { parse } from 'cookie';
import { json, Router, type CookieOptions, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import type { serverConfig } from '../config/env';
import { HttpError } from './http-error';
import { accessCookie } from './require-auth';
import { createAuthService } from './service';

const refreshCookie = 'sweety_refresh';

export function authRoutes(pool: Pool, config: ReturnType<typeof serverConfig>) {
  const auth = createAuthService(pool, config.jwtSecret);
  type Issued = Awaited<ReturnType<typeof auth.signup>>;
  const router = Router();
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    path: '/',
  };

  function respondWithSession(res: Response, issued: Issued, status = 200) {
    const { accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt, user } = issued;
    res.cookie(accessCookie, accessToken, { ...cookieOptions, expires: accessTokenExpiresAt });
    res.cookie(refreshCookie, refreshToken, { ...cookieOptions, expires: refreshTokenExpiresAt });
    res.status(status).json({ user, accessTokenExpiresAt, refreshTokenExpiresAt });
  }

  const cookies = (req: Request) => parse(req.headers.cookie ?? '');

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST' && !config.allowedOrigins.has(req.get('origin') ?? '')) {
      return next(new HttpError(403, 'Open the app at its configured URL and try again.'));
    }
    next();
  });
  router.use(json({ limit: '16kb' }));

  router.post('/signup', async (req, res) => respondWithSession(res, await auth.signup(req.body), 201));
  router.post('/login', async (req, res) => respondWithSession(res, await auth.login(req.body)));
  router.post('/refresh', async (req, res) => respondWithSession(res, await auth.refresh(cookies(req)[refreshCookie])));
  router.post('/logout', async (req, res) => {
    const tokens = cookies(req);
    await auth.logout(tokens[accessCookie], tokens[refreshCookie]);
    res.clearCookie(accessCookie, cookieOptions);
    res.clearCookie(refreshCookie, cookieOptions);
    res.status(204).end();
  });
  router.get('/me', async (req, res) => res.json({ user: await auth.me(cookies(req)[accessCookie]) }));
  return router;
}
