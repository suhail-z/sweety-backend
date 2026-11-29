import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { z } from 'zod';
import { calculateAge } from '../shared/age';
import { HttpError } from './http-error';

function readText(body: unknown, key: string) {
  if (typeof body !== 'object' || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

const emailSchema = z.email().max(254);
const dateSchema = z.iso.date();
const invalidBirthDate = 'Please enter a valid date of birth.';
export const invalidLoginMessage = 'The email, mobile number or password is incorrect.';

function normalizeMobileNumber(value: string) {
  const international = value.replace(/^00/, '+');
  const phone = parsePhoneNumberFromString(international, { defaultCountry: 'IN', extract: false });
  return phone?.isValid() && !phone.ext ? phone.number : undefined;
}

function readPassword(body: unknown, signup: boolean) {
  const password = readText(body, 'password');
  if (signup && (!password || [...password].length < 8 || Buffer.byteLength(password) > 72)) {
    throw new HttpError(400, 'Use a password with at least 8 characters and no more than 72 bytes.', 'password');
  }
  if (!password || Buffer.byteLength(password) > 72) throw new HttpError(401, invalidLoginMessage);
  return password;
}

export function loginInput(body: unknown) {
  const identifier = (readText(body, 'identifier') ?? readText(body, 'email')
    ?? readText(body, 'mobileNumber') ?? '').trim();
  const password = readPassword(body, false);
  if (identifier.includes('@') && emailSchema.safeParse(identifier).success) {
    return { email: identifier.toLowerCase(), password };
  }
  const mobileNumber = normalizeMobileNumber(identifier);
  if (mobileNumber) return { mobileNumber, password };
  throw new HttpError(401, invalidLoginMessage);
}

export function signupInput(body: unknown, today: string) {
  const fullName = readText(body, 'fullName')?.trim();
  if (!fullName || fullName.includes('\0') || [...fullName].length < 2 || [...fullName].length > 100) {
    throw new HttpError(400, 'Please enter your full name.', 'fullName');
  }
  const email = readText(body, 'email')?.trim().toLowerCase();
  if (!email) throw new HttpError(400, 'Please enter your email.', 'email');
  if (!emailSchema.safeParse(email).success) throw new HttpError(400, 'Please enter a valid email address.', 'email');

  const mobileInput = readText(body, 'mobileNumber')?.trim();
  if (!mobileInput) throw new HttpError(400, 'Please enter your mobile number.', 'mobileNumber');
  const mobileNumber = normalizeMobileNumber(mobileInput);
  if (!mobileNumber) throw new HttpError(400, 'Please enter a valid mobile number.', 'mobileNumber');

  const dateOfBirth = readText(body, 'dateOfBirth');
  if (!dateOfBirth) throw new HttpError(400, 'Please enter your date of birth.', 'dateOfBirth');
  if (!dateSchema.safeParse(dateOfBirth).success || dateOfBirth < '1900-01-01') {
    throw new HttpError(400, invalidBirthDate, 'dateOfBirth');
  }
  if (dateOfBirth > today) throw new HttpError(400, 'Date of birth cannot be in the future.', 'dateOfBirth');
  if (calculateAge(dateOfBirth, today) > 120) throw new HttpError(400, invalidBirthDate, 'dateOfBirth');

  return { mobileNumber, password: readPassword(body, true), fullName, email, dateOfBirth };
}
