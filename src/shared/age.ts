export function calculateAge(dateOfBirth: string, today: string): number {
  const birthYear = Number(dateOfBirth.split('-')[0]);
  const currentYear = Number(today.split('-')[0]);
  return currentYear - birthYear - Number(today.slice(5) < dateOfBirth.slice(5));
}
