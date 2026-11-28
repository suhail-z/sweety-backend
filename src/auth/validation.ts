import { HttpError } from './http-error';

function readText(body: unknown, key: string) {
  if (typeof body !== 'object' || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

export function credentials(body: unknown, signup: boolean) {
  const mobileNumber = readText(body, 'mobileNumber')?.trim();
  const mobilePattern = signup ? /^\+[1-9][0-9]{7,11}$/ : /^\+[1-9][0-9]{7,14}$/;
  if (!mobileNumber || !mobilePattern.test(mobileNumber)) {
    const formatHint = 'Enter a mobile number in international format, such as +919876543210.';
    throw new HttpError(400, signup ? formatHint + ' Use at most 12 digits, including the country code.' : formatHint);
  }

  const password = readText(body, 'password');
  if (signup && (!password || [...password].length < 8 || Buffer.byteLength(password) > 72)) {
    throw new HttpError(400, 'Use a password with at least 8 characters and no more than 72 bytes.');
  }
  if (!password || Buffer.byteLength(password) > 72) {
    throw new HttpError(401, 'Invalid mobile number or password.');
  }
  return { mobileNumber, password };
}

export function signupInput(body: unknown) {
  const input = credentials(body, true);
  const fullName = readText(body, 'fullName')?.trim();
  if (!fullName || fullName.includes('\0') || [...fullName].length < 2 || [...fullName].length > 100) {
    throw new HttpError(400, 'Enter a full name between 2 and 100 characters.');
  }

  const email = readText(body, 'email')?.trim().toLowerCase() || null;
  if ((body && typeof body === 'object' && 'email' in body && typeof body.email !== 'string')
    || (email && (email.length > 254 || !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(email)))) {
    throw new HttpError(400, 'Enter a valid email address.');
  }

  return { ...input, fullName, email };
}
