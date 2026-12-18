export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

export function gatewayConfig() {
  const timeout = Number(process.env.UPSTREAM_TIMEOUT_MS ?? 3000);
  if (!Number.isSafeInteger(timeout) || timeout <= 0)
    throw new Error('Invalid UPSTREAM_TIMEOUT_MS');
  const workforceUrl = requireEnv('WORKFORCE_URL');
  const attendanceUrl = requireEnv('ATTENDANCE_URL');
  for (const value of [workforceUrl, attendanceUrl]) {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol))
      throw new Error('Invalid upstream URL');
  }
  return {
    timeout,
    appOrigins: requireEnv('APP_ORIGINS')
      .split(',')
      .map((origin) => origin.trim()),
    cookieSecure: process.env.COOKIE_SECURE === 'true',
    redisUrl: requireEnv('REDIS_URL'),
    workforce: {
      url: workforceUrl,
      secret: requireEnv('WORKFORCE_INTERNAL_SECRET'),
    },
    attendance: {
      url: attendanceUrl,
      secret: requireEnv('ATTENDANCE_INTERNAL_SECRET'),
    },
  };
}

export type GatewayConfig = ReturnType<typeof gatewayConfig>;
export const GATEWAY_CONFIG = Symbol('GATEWAY_CONFIG');
