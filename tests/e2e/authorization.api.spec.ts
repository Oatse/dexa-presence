import { execFileSync } from 'node:child_process';
import {
  test,
  expect,
  prepareSeed,
  restoreSeed,
  resetLimits,
  sql,
  employeeWhere,
  login,
  actor,
  cookie,
  problem,
  baseURL,
  gatewayURL,
  hrPassword,
} from './support.js';

// Every documented operation must have a deliberate access policy.
const access: Record<string, 'public' | 'authenticated' | 'hr'> = {
  'GET /health': 'public',
  'POST /api/v1/auth/login': 'public',
  'GET /api/v1/auth/me': 'authenticated',
  'PATCH /api/v1/auth/password': 'authenticated',
  'POST /api/v1/auth/logout': 'authenticated',
  'GET /api/v1/departments': 'hr',
  'GET /api/v1/employees': 'hr',
  'POST /api/v1/employees': 'hr',
  'GET /api/v1/employees/{id}': 'hr',
  'PATCH /api/v1/employees/{id}': 'hr',
  'DELETE /api/v1/employees/{id}': 'hr',
  'POST /api/v1/employees/{id}/activate': 'hr',
  'POST /api/v1/employees/{id}/reset-password': 'hr',
  'GET /api/v1/attendances/me/today': 'authenticated',
  'GET /api/v1/attendances/me': 'authenticated',
  'POST /api/v1/attendances/check-in': 'authenticated',
  'POST /api/v1/attendances/check-out': 'authenticated',
  'GET /api/v1/monitoring/today': 'hr',
  'GET /api/v1/monitoring/summary': 'hr',
  'GET /api/v1/attendances': 'hr',
  'GET /api/v1/attendances/{id}': 'authenticated',
  'GET /api/v1/attendances/{attendanceId}/evidences/{type}': 'authenticated',
};
// Swagger routes are infrastructure endpoints, absent from their own document.
const publicOperations = [
  'POST /api/v1/auth/login',
  'GET /health',
  'GET /docs',
  'GET /docs-json',
];
const forcedAllowed = [
  'GET /api/v1/auth/me',
  'PATCH /api/v1/auth/password',
  'POST /api/v1/auth/logout',
];
const methods = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
];

test.beforeEach(prepareSeed);
test.afterEach(restoreSeed);

test('every OpenAPI operation enforces its access policy and mutation protection', async ({
  playwright,
}) => {
  test.setTimeout(60_000);
  const anonymous = await playwright.request.newContext({
    baseURL: gatewayURL,
  });
  const employee = await playwright.request.newContext({ baseURL: gatewayURL });
  const hr = await playwright.request.newContext({ baseURL: gatewayURL });
  try {
    const document = await anonymous.get('/docs-json');
    expect(document.status()).toBe(200);
    const spec = (await document.json()) as {
      paths: Record<string, Record<string, unknown>>;
    };
    const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
      Object.keys(item)
        .filter((method) => methods.includes(method))
        .map((method) => `${method.toUpperCase()} ${path}`),
    );
    expect(operations.sort()).toEqual(Object.keys(access).sort());
    expect(
      Object.keys(access)
        .filter((key) => access[key] === 'public')
        .sort(),
    ).toEqual(publicOperations.filter((key) => !key.includes('/docs')).sort());
    const employeeLogin = await login(employee);
    const user = await actor(employeeLogin);
    const employeeCookie = cookie(employeeLogin);
    const admin = await actor(await login(hr, 'hr@example.com', hrPassword));
    for (const operation of [
      ...operations.filter((key) => key !== 'POST /api/v1/auth/logout'),
      'POST /api/v1/auth/logout',
    ]) {
      await test.step(operation, async () => {
        resetLimits();
        const [method, template] = operation.split(' ') as [string, string];
        const path = template.replace(/\{([^}]+)\}/g, (_, name: string) =>
          name === 'type' ? 'CHECK_IN' : '00000000-0000-4000-8000-000000000000',
        );
        const mutation = !['GET', 'HEAD'].includes(method);
        if (!publicOperations.includes(operation)) {
          await problem(
            await anonymous.fetch(path, {
              method,
              headers: { Origin: baseURL },
            }),
            401,
            'UNAUTHENTICATED',
          );
          if (access[operation] === 'hr')
            await problem(
              await employee.fetch(path, {
                method,
                headers: { Origin: baseURL, 'X-CSRF-Token': user.csrfToken },
              }),
              403,
              'FORBIDDEN',
            );
          sql(
            `UPDATE accounts SET must_change_password = true WHERE ${employeeWhere}`,
          );
          try {
            // Explicit Cookie survives the me/logout exceptions without mutating credentials.
            const response = await anonymous.fetch(path, {
              method,
              headers: {
                Origin: baseURL,
                Cookie: employeeCookie,
                'X-CSRF-Token': user.csrfToken,
              },
              data: mutation ? {} : undefined,
            });
            if (!forcedAllowed.includes(operation))
              await problem(response, 403, 'PASSWORD_CHANGE_REQUIRED');
            else
              expect(response.status()).toBe(
                operation.endsWith('/me')
                  ? 200
                  : operation.endsWith('/password')
                    ? 400
                    : 204,
              );
          } finally {
            sql(
              `UPDATE accounts SET must_change_password = false WHERE ${employeeWhere}`,
            );
          }
        } else if (method === 'GET') {
          expect((await anonymous.get(path)).status()).toBe(200);
        } else {
          // Invalid data reaches public login validation rather than a session guard.
          await problem(
            await anonymous.fetch(path, {
              method,
              headers: { Origin: baseURL },
              data: {},
            }),
            400,
            'VALIDATION_FAILED',
          );
        }
        if (mutation) {
          await problem(
            await hr.fetch(path, {
              method,
              headers: { 'X-CSRF-Token': admin.csrfToken },
            }),
            403,
            'CSRF_REJECTED',
          );
          await problem(
            await hr.fetch(path, {
              method,
              headers: {
                Origin: 'https://untrusted.example',
                'X-CSRF-Token': admin.csrfToken,
              },
            }),
            403,
            'CSRF_REJECTED',
          );
          if (
            !publicOperations.includes(operation) &&
            !operation.endsWith('/logout')
          )
            await problem(
              await hr.fetch(path, { method, headers: { Origin: baseURL } }),
              403,
              'CSRF_REJECTED',
            );
        }
      });
    }
    for (const endpoint of ['/docs', '/docs-json'])
      expect((await anonymous.get(endpoint)).status()).toBe(200);
  } finally {
    await Promise.all([anonymous.dispose(), employee.dispose(), hr.dispose()]);
  }
});

test('both internal services reject requests without an internal token', () => {
  for (const service of ['workforce-service', 'attendance-service']) {
    const result = execFileSync(
      'docker',
      [
        'compose',
        'exec',
        '-T',
        service,
        'node',
        '-e',
        "fetch('http://127.0.0.1:' + process.env.PORT + '/health').then(async r => console.log(JSON.stringify({ status: r.status, body: await r.json() }))).catch(() => process.exit(1))",
      ],
      { encoding: 'utf8' },
    );
    const response = JSON.parse(result) as { status: number };
    expect(response.status, service).toBe(401);
  }
});
