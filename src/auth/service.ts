import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Pool, PoolClient } from 'pg';
import { todayInAppTimezone } from '../shared/clock';
import { bcryptRounds, hashPassword } from './password';
import { transaction } from '../db/pool';
import { HttpError } from './http-error';
import * as repository from './repository';
import type { Profile, Session } from './repository';
import { invalidLoginMessage, loginInput, signupInput } from './validation';

const accessLifetime = 15 * 60;
const tokenScope = { issuer: 'sweety-api', audience: 'sweety-ui' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const hashToken = (token: string) => createHash('sha256').update(token).digest();
const newToken = () => randomBytes(32).toString('base64url');
const duplicateErrors = {
  users_email_unique_idx: new HttpError(409, 'An account with this email already exists.', 'email', 'EMAIL_TAKEN'),
  users_mobile_number_key: new HttpError(409, 'An account with this mobile number already exists.', 'mobileNumber', 'MOBILE_TAKEN'),
};
const dummyHash = bcrypt.hashSync(newToken(), bcryptRounds);

export function createAuthService(pool: Pool, secret: string, today = todayInAppTimezone) {
  function accessClaims(token?: string, ignoreExpiration = false) {
    if (!token) return undefined;
    try {
      const claims = jwt.verify(token, secret, { ...tokenScope, algorithms: ['HS256'], ignoreExpiration });
      if (typeof claims === 'object' && claims !== null && claims.typ === 'access'
        && typeof claims.sub === 'string' && uuid.test(claims.sub)
        && typeof claims.sid === 'string' && uuid.test(claims.sid)
        && Number.isInteger(claims.ver) && claims.ver >= -2147483648 && claims.ver <= 2147483647
        && Number.isInteger(claims.exp)) {
        return { userId: claims.sub, sessionId: claims.sid, version: claims.ver as number };
      }
    } catch {
      return undefined;
    }
  }

  function issue(profile: Profile, session: Session, refreshToken: string) {
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + accessLifetime;
    const accessToken = jwt.sign(
      { typ: 'access', sid: session.sessionId, ver: session.sessionVersion, iat, exp },
      secret, { ...tokenScope, algorithm: 'HS256', subject: profile.id },
    );
    const { id, fullName, mobileNumber, email, role } = profile;
    return {
      accessToken, refreshToken,
      accessTokenExpiresAt: new Date(exp * 1000),
      refreshTokenExpiresAt: session.expiresAt,
      user: { id, fullName, mobileNumber, email, role },
    };
  }

  async function startSession(client: PoolClient, user: Profile & { sessionVersion: number }) {
    const token = newToken();
    const session = await repository.insertSession(client, user.id, user.sessionVersion, hashToken(token));
    return issue(user, session, token);
  }

  return {
    async signup(body: unknown) {
      const input = signupInput(body, today());
      const conflicts = await repository.signupConflicts(pool, input.email, input.mobileNumber);
      if (conflicts.email) throw duplicateErrors.users_email_unique_idx;
      if (conflicts.mobile) throw duplicateErrors.users_mobile_number_key;
      const hash = await hashPassword(input.password);
      try {
        return await transaction(pool, async client => {
          const user = await repository.insertUser(client, input.fullName, input.mobileNumber, input.email, hash, input.dateOfBirth);
          return startSession(client, user);
        });
      } catch (error) {
        if (typeof error === 'object' && error && 'code' in error && error.code === '23505'
          && 'constraint' in error && Object.hasOwn(duplicateErrors, String(error.constraint))) {
          throw duplicateErrors[error.constraint as keyof typeof duplicateErrors];
        }
        throw error;
      }
    },

    async login(body: unknown) {
      const input = loginInput(body);
      const result = await transaction(pool, async client => {
        const user = await repository.lockUserForLogin(client, input);
        const validPassword = await bcrypt.compare(input.password, user?.passwordHash ?? dummyHash);
        if (!user || (user.lockedUntil && user.lockedUntil.getTime() > Date.now())) return null;

        if (!validPassword) {
          await repository.recordLoginFailure(client, user);
          return null;
        }

        await repository.recordLoginSuccess(client, user.id);
        return startSession(client, user);
      });
      if (!result) throw new HttpError(401, invalidLoginMessage);
      return result;
    },

    async refresh(token?: string) {
      if (!token || !tokenFormat.test(token)) throw new HttpError(401, 'Session expired. Sign in again.');
      const hash = hashToken(token);
      const result = await transaction(pool, async client => {
        const sessionId = await repository.lockSessionForRefresh(client, hash);
        if (!sessionId) return null;
        // Read token state in a new statement after any competing rotation commits.
        const session = await repository.refreshState(client, sessionId, hash);
        if (!session) return null;
        if (session.rotated && !session.concurrent) {
          await repository.revokeSession(client, sessionId);
          return null;
        }
        if (!session.versionMatches) return null;
        if (session.concurrent) return 'concurrent';

        const next = newToken();
        await repository.rotateRefreshToken(client, sessionId, hash, hashToken(next));
        return issue(session, session, next);
      });
      if (result === 'concurrent') throw new HttpError(409, 'Session refresh is already in progress.');
      if (!result) throw new HttpError(401, 'Session expired. Sign in again.');
      return result;
    },

    async me(token?: string) {
      const claims = accessClaims(token);
      const user = claims && await repository.activeProfile(pool, claims.sessionId, claims.userId, claims.version);
      if (!user) throw new HttpError(401, 'Authentication required.');
      return user;
    },

    async logout(access?: string, refresh?: string) {
      const claims = accessClaims(access, true);
      const hash = refresh && tokenFormat.test(refresh) ? hashToken(refresh) : null;
      if (claims || hash) {
        await repository.revokeFromCredentials(pool, hash, claims?.sessionId, claims?.userId);
      }
    },
  };
}
