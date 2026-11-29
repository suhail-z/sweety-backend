export type UserRole = 'PATIENT' | 'DOCTOR';

export interface UserRecord {
  id: string;
  fullName: string;
  mobileNumber: string; // E.164
  email: string;
  role: UserRole;
  dateOfBirth: string;
  passwordHash: string;
  sessionVersion: number;
  failedLoginAttempts: number;
  lastLoginAt: Date | null;
  lockedUntil: Date | null;
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
