import bcrypt from 'bcryptjs';
export const bcryptRounds = 12;
export const hashPassword = (password: string) => bcrypt.hash(password, bcryptRounds);
