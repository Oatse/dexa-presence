export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

export function photoRetentionDays(): number {
  const value = process.env.PHOTO_RETENTION_DAYS ?? '90';
  const days = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(days))
    throw new Error('PHOTO_RETENTION_DAYS must be a positive integer');
  return days;
}
