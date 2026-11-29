import { HttpError } from './http-error';

function readText(body: unknown, key: string) {
  if (typeof body !== 'object' || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

const emailPattern = /^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/;
const internationalMobilePattern = /^\+[1-9][0-9]{7,14}$/;
export const invalidLoginMessage = 'Invalid mobile number, email, or password.';

function normalizeMobileNumber(value: string | undefined) {
  const number = value?.trim().replace(/[\p{Zs}\p{Pd}()]/gu, '');
  if (number?.startsWith('00')) return '+' + number.slice(2);
  if (number && /^[1-9][0-9]{9}$/.test(number)) return '+91' + number;
  return number;
}

function readPassword(body: unknown, signup: boolean) {
  const password = readText(body, 'password');
  if (signup && (!password || [...password].length < 8 || Buffer.byteLength(password) > 72)) {
    throw new HttpError(400, 'Use a password with at least 8 characters and no more than 72 bytes.');
  }
  if (!password || Buffer.byteLength(password) > 72) {
    throw new HttpError(401, invalidLoginMessage);
  }
  return password;
}

export function loginInput(body: unknown) {
  const identifier = (readText(body, 'identifier') ?? readText(body, 'email')
    ?? readText(body, 'mobileNumber'))?.trim();
  if (identifier?.includes('@')) {
    const email = identifier.toLowerCase();
    if (email.length > 254 || !emailPattern.test(email)) {
      throw new HttpError(400, 'Enter a valid email address.');
    }
    return { email, password: readPassword(body, false) };
  }
  const mobileNumber = normalizeMobileNumber(identifier);
  if (!mobileNumber || !internationalMobilePattern.test(mobileNumber)) {
    throw new HttpError(400, 'Enter your email or an international mobile number, such as +919876543210.');
  }
  return { mobileNumber, password: readPassword(body, false) };
}

export function signupInput(body: unknown) {
  const mobileNumber = normalizeMobileNumber(readText(body, 'mobileNumber'));
  if (!mobileNumber || !internationalMobilePattern.test(mobileNumber)) {
    throw new HttpError(400, 'Enter a valid mobile number, such as 9876543210.');
  }
  const password = readPassword(body, true);
  const fullName = readText(body, 'fullName')?.trim();
  if (!fullName || fullName.includes('\0') || [...fullName].length < 2 || [...fullName].length > 100) {
    throw new HttpError(400, 'Enter a full name between 2 and 100 characters.');
  }

  const email = readText(body, 'email')?.trim().toLowerCase();
  if (!email) throw new HttpError(400, 'Enter your email address.');
  if (email.length > 254 || !emailPattern.test(email)) {
    throw new HttpError(400, 'Enter a valid email address.');
  }

  return { mobileNumber, password, fullName, email };
}
