import type { Pool, PoolClient } from 'pg';
import type { UserRecord } from '../types/user';

export type Profile = Pick<UserRecord, 'id' | 'fullName' | 'mobileNumber' | 'email' | 'role'>;
type LoginUser = Profile & Pick<UserRecord, 'passwordHash' | 'sessionVersion' | 'failedLoginAttempts' | 'lockedUntil'>;
export type Session = { sessionId: string; expiresAt: Date; sessionVersion: number };

const profileColumns = 'u.id, u.full_name AS "fullName", u.mobile_number AS "mobileNumber", u.email, u.role';

export async function upsertSeedUser(
  client: PoolClient,
  user: Pick<UserRecord, 'fullName' | 'email' | 'mobileNumber' | 'passwordHash' | 'role' | 'dateOfBirth'>,
) {
  const { rows } = await client.query<{ id: string }>(`
    INSERT INTO users (full_name, email, mobile_number, password_hash, role, date_of_birth, password_changed_at)
    VALUES ($1, $2, $3, $4, $5, $6, now())
    ON CONFLICT (lower(email)) DO UPDATE SET
      full_name = EXCLUDED.full_name, mobile_number = EXCLUDED.mobile_number,
      password_hash = EXCLUDED.password_hash, role = EXCLUDED.role, date_of_birth = EXCLUDED.date_of_birth,
      session_version = users.session_version + 1, password_changed_at = now(),
      failed_login_attempts = 0, locked_until = NULL
    RETURNING id
  `, [user.fullName, user.email, user.mobileNumber, user.passwordHash, user.role, user.dateOfBirth]);
  return rows[0].id;
}

export async function signupConflicts(pool: Pool, email: string, mobileNumber: string) {
  const { rows } = await pool.query<{ email: boolean; mobile: boolean }>(`
    SELECT EXISTS (SELECT 1 FROM users WHERE lower(email) = $1) AS email,
           EXISTS (SELECT 1 FROM users WHERE mobile_number = $2) AS mobile
  `, [email, mobileNumber]);
  return rows[0];
}

export async function insertUser(
  client: PoolClient, fullName: string, mobileNumber: string, email: string, passwordHash: string, dateOfBirth: string,
) {
  const { rows } = await client.query<Profile & Pick<UserRecord, 'sessionVersion'>>(`
    INSERT INTO users AS u (full_name, mobile_number, email, password_hash, date_of_birth, role)
    VALUES ($1, $2, $3, $4, $5, 'PATIENT')
    RETURNING ${profileColumns}, session_version AS "sessionVersion"
  `, [fullName, mobileNumber, email, passwordHash, dateOfBirth]);
  return rows[0];
}

export async function lockUserForLogin(
  client: PoolClient, identity: { email: string } | { mobileNumber: string },
) {
  const byEmail = 'email' in identity;
  const { rows } = await client.query<LoginUser>(`
    SELECT ${profileColumns}, password_hash AS "passwordHash", session_version AS "sessionVersion",
           failed_login_attempts AS "failedLoginAttempts", locked_until AS "lockedUntil"
    FROM users u WHERE ${byEmail ? 'lower(email) = $1 AND email IS NOT NULL' : 'mobile_number = $1'} FOR UPDATE
  `, [byEmail ? identity.email : identity.mobileNumber]);
  return rows[0];
}

export async function recordLoginFailure(client: PoolClient, user: LoginUser) {
  // The caller has already ruled out an active lock.
  const attempts = user.lockedUntil ? 1 : user.failedLoginAttempts + 1;
  await client.query(`
    UPDATE users SET failed_login_attempts = $2,
      locked_until = CASE WHEN $2 >= 5 THEN statement_timestamp() + INTERVAL '15 minutes' END
    WHERE id = $1
  `, [user.id, attempts]);
}

export async function recordLoginSuccess(client: PoolClient, userId: string) {
  await client.query(`
    UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = statement_timestamp()
    WHERE id = $1
  `, [userId]);
}

export async function insertRefreshToken(client: PoolClient, sessionId: string, hash: Buffer) {
  await client.query('INSERT INTO auth_refresh_tokens (session_id, token_hash) VALUES ($1, $2)', [sessionId, hash]);
}

export async function insertSession(client: PoolClient, userId: string, version: number, hash: Buffer) {
  const { rows } = await client.query<Session>(`
    INSERT INTO auth_sessions (user_id, session_version) VALUES ($1, $2)
    RETURNING id AS "sessionId", expires_at AS "expiresAt", session_version AS "sessionVersion"
  `, [userId, version]);
  await insertRefreshToken(client, rows[0].sessionId, hash);
  return rows[0];
}

export async function lockSessionForRefresh(client: PoolClient, hash: Buffer) {
  const { rows } = await client.query<{ id: string }>(`
    SELECT s.id FROM auth_sessions s JOIN auth_refresh_tokens t ON t.session_id = s.id
    WHERE t.token_hash = $1 FOR UPDATE OF s
  `, [hash]);
  return rows[0]?.id;
}

export async function refreshState(client: PoolClient, sessionId: string, hash: Buffer) {
  const { rows } = await client.query<Profile & Session & {
    rotated: boolean; concurrent: boolean; versionMatches: boolean;
  }>(`
    SELECT ${profileColumns}, s.id AS "sessionId", s.expires_at AS "expiresAt",
      s.session_version AS "sessionVersion", t.rotated_at IS NOT NULL AS rotated,
      s.session_version = u.session_version AS "versionMatches",
      COALESCE(t.rotated_at >= statement_timestamp() - INTERVAL '30 seconds'
        AND t.replaced_by_hash = current_token.token_hash, false) AS concurrent
    FROM auth_sessions s
    JOIN users u ON u.id = s.user_id
    JOIN auth_refresh_tokens t ON t.session_id = s.id AND t.token_hash = $2
    JOIN auth_refresh_tokens current_token ON current_token.session_id = s.id AND current_token.rotated_at IS NULL
    WHERE s.id = $1 AND s.revoked_at IS NULL AND s.expires_at > statement_timestamp()
    FOR SHARE OF u
  `, [sessionId, hash]);
  return rows[0];
}

export async function rotateRefreshToken(client: PoolClient, sessionId: string, previous: Buffer, next: Buffer) {
  await client.query(`
    UPDATE auth_refresh_tokens SET rotated_at = statement_timestamp(), replaced_by_hash = $2 WHERE token_hash = $1
  `, [previous, next]);
  await insertRefreshToken(client, sessionId, next);
}

export async function revokeSession(client: PoolClient, sessionId: string) {
  await client.query('UPDATE auth_sessions SET revoked_at = statement_timestamp() WHERE id = $1 AND revoked_at IS NULL', [sessionId]);
}

export async function revokeFromCredentials(pool: Pool, hash: Buffer | null, sessionId?: string, userId?: string) {
  await pool.query(`
    UPDATE auth_sessions s SET revoked_at = statement_timestamp()
    WHERE s.revoked_at IS NULL AND (
      (s.id = $2 AND s.user_id = $3)
      OR s.id = (SELECT session_id FROM auth_refresh_tokens WHERE token_hash = $1)
    )
  `, [hash, sessionId, userId]);
}

export async function activeProfile(pool: Pool, sessionId: string, userId: string, version: number) {
  const { rows } = await pool.query<Profile>(`
    SELECT ${profileColumns} FROM auth_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = $1 AND u.id = $2 AND s.session_version = $3 AND u.session_version = $3
      AND s.revoked_at IS NULL AND s.expires_at > statement_timestamp()
  `, [sessionId, userId, version]);
  return rows[0];
}
