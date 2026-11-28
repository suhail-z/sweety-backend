export interface UserRecord {
  id: string;
  fullName: string;
  mobileNumber: string; // E.164
  email: string | null;
  passwordHash: string;
  sessionVersion: number;
  failedLoginAttempts: number;
  lastLoginAt: Date | null;
  lockedUntil: Date | null;
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
