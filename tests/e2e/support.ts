import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import {
  test as base,
  expect,
  type APIRequestContext,
  type APIResponse,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { deviceLocation } from './geolocation.js';
import type { AuthResponse } from '../../packages/contracts/src/index.js';
import {
  EMPLOYEE_ID,
  HR_EMPLOYEE_ID,
} from '../../apps/workforce-service/prisma/fixture-ids.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const envPath = `${root}.env`;
const fileEnv = existsSync(envPath)
  ? parseEnv(readFileSync(envPath, 'utf8'))
  : {};
function env(name: string) {
  const value = process.env[name] ?? fileEnv[name];
  if (!value) throw new Error(`Set ${name} in the environment or root .env`);
  return value;
}
export const employeePassword = env('SEED_EMPLOYEE_PASSWORD');
export const hrPassword = env('SEED_HR_PASSWORD');
export const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8080';
export const gatewayURL =
  process.env.E2E_GATEWAY_URL ?? 'http://127.0.0.1:3000';
export const auth = '/api/v1/auth';

export const attendanceLocation = JSON.stringify({
  latitude: deviceLocation.geolocation.latitude,
  longitude: deviceLocation.geolocation.longitude,
  accuracyM: deviceLocation.geolocation.accuracy,
});

function compose(args: string[]) {
  return execFileSync('docker', ['compose', 'exec', '-T', ...args], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
}
export function resetLimits() {
  const redis = [
    '-e',
    `REDISCLI_AUTH=${env('REDIS_PASSWORD')}`,
    'redis',
    'redis-cli',
    '--raw',
  ];
  for (const pattern of ['rl:*', 'auth:fail:*']) {
    const keys = compose([...redis, '--scan', '--pattern', pattern])
      .split('\n')
      .filter(Boolean);
    if (keys.length) compose([...redis, 'DEL', ...keys]);
  }
}
function mysql(service: 'WORKFORCE' | 'ATTENDANCE', statement: string) {
  return compose([
    '-e',
    `MYSQL_PWD=${env(`${service}_DB_PASSWORD`)}`,
    'mysql',
    'mysql',
    '--batch',
    '--skip-column-names',
    '-u',
    env(`${service}_DB_USER`),
    `${service.toLowerCase()}_db`,
    '-e',
    statement,
  ]);
}
export const sql = (statement: string) => mysql('WORKFORCE', statement);
export const attendanceSql = (statement: string) =>
  mysql('ATTENDANCE', statement);
export const photoCount = () =>
  Number(
    compose([
      'attendance-service',
      'sh',
      '-c',
      'find "$PHOTO_DIR" -name "*.jpg" | wc -l',
    ]),
  );
/** Clears the seeded users' attendance and every stored photo. */
export function resetAttendance() {
  const seeded = `'${HR_EMPLOYEE_ID}', '${EMPLOYEE_ID}'`;
  mysql(
    'ATTENDANCE',
    `DELETE e FROM attendance_evidences e
    JOIN attendances a ON a.id = e.attendance_id WHERE a.employee_id IN (${seeded});
    DELETE FROM attendances WHERE employee_id IN (${seeded})`,
  );
  compose(['attendance-service', 'sh', '-c', 'rm -f "$PHOTO_DIR"/*.jpg']);
}
export const employeeWhere =
  "employee_id = (SELECT id FROM employees WHERE work_email = 'budi@example.com')";
export function employeeStatus(status: 'ACTIVE' | 'INACTIVE') {
  sql(
    `UPDATE employees SET status = '${status}' WHERE work_email = 'budi@example.com'`,
  );
}

export const test = base.extend<{
  browserErrors: void;
  stableBusinessDate: void;
}>({
  browserErrors: [
    async ({ browser }, use, testInfo) => {
      const errors: string[] = [];
      const watchPage = (page: Page) => {
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
          if (message.type() !== 'error') return;
          const text = message.text();
          const url = message.location().url;
          // The app probes its session before showing the sign-in screen.
          if (
            url.endsWith('/api/v1/auth/me') &&
            text ===
              'Failed to load resource: the server responded with a status of 401 (Unauthorized)'
          )
            return;
          if (
            text.startsWith('Failed to load resource:') &&
            testInfo.annotations.some(
              (annotation) => annotation.type === 'expected-network-errors',
            )
          )
            return;
          errors.push(`${text} (${url})`);
        });
      };
      const watchContext = (context: BrowserContext) => {
        context.on('page', watchPage);
        context.pages().forEach(watchPage);
        return context;
      };
      // Journeys create independent contexts; hook them before their first page.
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) =>
        watchContext(await newContext({ ...deviceLocation, ...options }));
      try {
        await use();
      } finally {
        browser.newContext = newContext;
        expect(errors, 'Unexpected browser errors').toEqual([]);
      }
    },
    { auto: true },
  ],
  stableBusinessDate: [
    async ({ request }, use, testInfo) => {
      if (
        !/(?:attendance|history|monitoring|reviewer|keyboard)[^/]*\.spec\.ts$/.test(
          testInfo.file,
        )
      ) {
        await use();
        return;
      }
      const response = await request.get(`${gatewayURL}/health`);
      expect(response.status()).toBe(200);
      const time = Date.parse(response.headers().date!);
      expect(Number.isFinite(time)).toBe(true);
      const seconds = (time / 1000 + 7 * 3600) % 86400;
      test.skip(
        seconds < 120 || seconds >= 86400 - 120,
        'Within two minutes of WIB midnight (gateway time); attendance journeys require one business date.',
      );
      await use();
    },
    { auto: true },
  ],
});
let seededState: string[][] = [];
export function prepareSeed() {
  resetLimits();
  seededState = [];
  const rows =
    sql(`SELECT e.id, e.status, a.must_change_password, a.session_version
    FROM employees e JOIN accounts a ON a.employee_id = e.id
    WHERE e.work_email IN ('hr@example.com', 'budi@example.com')`).split('\n');
  expect(rows).toHaveLength(2);
  for (const row of rows) {
    const values = row.split('\t');
    const [id, status, forced, version] = values;
    expect(id).toMatch(/^[a-f0-9-]{36}$/);
    expect(['ACTIVE', 'INACTIVE']).toContain(status);
    expect(forced).toMatch(/^[01]$/);
    expect(version).toMatch(/^\d+$/);
    seededState.push(values);
  }
}
export function restoreSeed() {
  for (const [id, status, forced, version] of seededState)
    sql(`UPDATE employees SET status = '${status}' WHERE id = '${id}';
      UPDATE accounts SET must_change_password = ${forced}, session_version = ${version} WHERE employee_id = '${id}'`);
}
export { expect };

export async function login(
  request: APIRequestContext,
  identifier = 'EMP-2',
  password = employeePassword,
) {
  return request.post(`${auth}/login`, {
    headers: { Origin: baseURL },
    data: { identifier, password },
  });
}
export async function actor(response: APIResponse): Promise<AuthResponse> {
  expect(response.status()).toBe(200);
  return (await response.json()) as AuthResponse;
}
export function cookie(response: APIResponse) {
  const setCookie = response.headers()['set-cookie'];
  expect(setCookie).toBeTruthy();
  return setCookie!.split(';')[0]!;
}

type Problem = {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  requestId: string;
};
export async function problem(
  response: APIResponse,
  status: number,
  code: string,
) {
  expect(response.status()).toBe(status);
  expect(response.headers()['content-type']).toContain(
    'application/problem+json',
  );
  const body = (await response.json()) as Problem;
  expect(body).toEqual({
    type: 'about:blank',
    title: expect.any(String),
    status,
    detail: expect.any(String),
    code,
    requestId: expect.any(String),
  });
  expect(body.requestId).toMatch(/^[a-f0-9-]{36}$/);
  return body;
}

/** Remove only the synthetic employee and evidence created by a test. */
export function removeUxEmployee(email: string) {
  if (!/^(?:ux|synthetic)-[a-f0-9-]+@example\.com$/.test(email))
    throw new Error('Expected a synthetic UX email');
  const id = sql(`SELECT id FROM employees WHERE work_email = '${email}'`);
  if (!id) return;
  expect(id).toMatch(/^[a-f0-9-]{36}$/);
  const keys = attendanceSql(
    `SELECT e.storage_key FROM attendance_evidences e JOIN attendances a ON a.id = e.attendance_id WHERE a.employee_id = '${id}'`,
  )
    .split('\n')
    .filter(Boolean);
  for (const key of keys) {
    expect(key).toMatch(/^[a-f0-9-]{36}$/);
    compose([
      'attendance-service',
      'sh',
      '-c',
      'rm -f "$PHOTO_DIR/$1.jpg"',
      'sh',
      key,
    ]);
  }
  attendanceSql(
    `DELETE e FROM attendance_evidences e JOIN attendances a ON a.id = e.attendance_id WHERE a.employee_id = '${id}'; DELETE FROM attendances WHERE employee_id = '${id}'`,
  );
  sql(
    `DELETE FROM accounts WHERE employee_id = '${id}'; DELETE FROM employees WHERE id = '${id}'`,
  );
}
