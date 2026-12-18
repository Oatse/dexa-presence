import { createHash, randomUUID } from 'node:crypto';
import type {
  Department,
  EmployeeCreated,
} from '../../packages/contracts/src/index.js';
import { execFileSync } from 'node:child_process';
import { HR_EMPLOYEE_ID } from '../../apps/workforce-service/prisma/fixture-ids.js';
import {
  test,
  expect,
  baseURL,
  login,
  actor,
  problem,
  hrPassword,
  prepareSeed,
  restoreSeed,
  sql,
  cookie,
} from './support.js';

test.beforeEach(prepareSeed);
test.afterEach(restoreSeed);

test('HR provisions, resets, deactivates and reactivates an employee without restoring stale sessions', async ({
  request,
  playwright,
}) => {
  const hr = await actor(await login(request, 'hr@example.com', hrPassword));
  const headers = { Origin: baseURL, 'X-CSRF-Token': hr.csrfToken };
  const departments = await request.get('/api/v1/departments');
  expect(departments.status()).toBe(200);
  const [department] = (await departments.json()) as Department[];
  expect(department).toBeDefined();
  const email = `synthetic-${randomUUID()}@example.com`;
  const employeeContext = await playwright.request.newContext({ baseURL });
  const staleContext = await playwright.request.newContext({ baseURL });
  let id: string | undefined;
  try {
    const response = await request.post('/api/v1/employees', {
      headers,
      data: {
        fullName: 'Synthetic Employee',
        workEmail: email,
        departmentId: department!.id,
        jobTitle: 'Test',
        joinDate: '2026-12-18',
      },
    });
    expect(response.status()).toBe(201);
    const created = (await response.json()) as EmployeeCreated;
    id = created.employee.id;
    const first = await actor(
      await login(employeeContext, email, created.temporaryPassword),
    );
    expect(first.mustChangePassword).toBe(true);
    await problem(
      await employeeContext.get('/api/v1/employees'),
      403,
      'PASSWORD_CHANGE_REQUIRED',
    );
    const password = `Synthetic-${randomUUID()}`;
    const changed = await employeeContext.patch('/api/v1/auth/password', {
      headers: { Origin: baseURL, 'X-CSRF-Token': first.csrfToken },
      data: {
        currentPassword: created.temporaryPassword,
        newPassword: password,
      },
    });
    expect(changed.status()).toBe(200);
    await problem(
      await employeeContext.get('/api/v1/employees'),
      403,
      'FORBIDDEN',
    );
    const session = await actor(
      await login(staleContext, created.employee.nik, password),
    );
    expect(session.mustChangePassword).toBe(false);
    await problem(
      await employeeContext.post(`/api/v1/employees/${id}/reset-password`, {
        headers: {
          Origin: baseURL,
          'X-CSRF-Token': (await actor(changed)).csrfToken,
        },
      }),
      403,
      'FORBIDDEN',
    );
    await problem(
      await request.post(`/api/v1/employees/${HR_EMPLOYEE_ID}/reset-password`, {
        headers,
      }),
      403,
      'FORBIDDEN',
    );
    const sessionResponse = await login(staleContext, email, password);
    await actor(sessionResponse);
    const sessionToken = cookie(sessionResponse).split('=')[1]!;
    const sessionKey = `session:${createHash('sha256').update(sessionToken).digest('hex')}`;
    function redisSessionExists() {
      return execFileSync(
        'docker',
        [
          'compose',
          'exec',
          '-T',
          'redis',
          'sh',
          '-c',
          'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli EXISTS "$1"',
          'sh',
          sessionKey,
        ],
        { encoding: 'utf8' },
      ).trim();
    }
    expect(redisSessionExists()).toBe('1');
    const resetResponse = await request.post(
      `/api/v1/employees/${id}/reset-password`,
      { headers },
    );
    expect(resetResponse.status()).toBe(200);
    const reset = (await resetResponse.json()) as EmployeeCreated;
    // The stale token remains in Redis: validity must come from MySQL's session version.
    expect(redisSessionExists()).toBe('1');
    await problem(
      await staleContext.get('/api/v1/auth/me'),
      401,
      'UNAUTHENTICATED',
    );
    expect(redisSessionExists()).toBe('1');
    await problem(
      await employeeContext.get('/api/v1/auth/me'),
      401,
      'UNAUTHENTICATED',
    );
    await problem(
      await login(employeeContext, email, password),
      401,
      'INVALID_CREDENTIALS',
    );
    const resetActor = await actor(
      await login(employeeContext, email, reset.temporaryPassword),
    );
    expect(resetActor.mustChangePassword).toBe(true);
    await problem(
      await employeeContext.get('/api/v1/attendances/me/today'),
      403,
      'PASSWORD_CHANGE_REQUIRED',
    );
    const resetChanged = await employeeContext.patch('/api/v1/auth/password', {
      headers: { Origin: baseURL, 'X-CSRF-Token': resetActor.csrfToken },
      data: { currentPassword: reset.temporaryPassword, newPassword: password },
    });
    expect(resetChanged.status()).toBe(200);
    expect(
      (await request.delete(`/api/v1/employees/${id}`, { headers })).status(),
    ).toBe(204);
    await problem(
      await employeeContext.get('/api/v1/auth/me'),
      401,
      'UNAUTHENTICATED',
    );
    await problem(
      await request.post(`/api/v1/employees/${id}/reset-password`, { headers }),
      409,
      'EMPLOYEE_INACTIVE',
    );
    // This second context keeps its old cookie until after reactivation.
    expect(
      (
        await request.post(`/api/v1/employees/${id}/activate`, { headers })
      ).status(),
    ).toBe(200);
    await problem(
      await staleContext.get('/api/v1/auth/me'),
      401,
      'UNAUTHENTICATED',
    );
    expect(
      (await actor(await login(employeeContext, email, password)))
        .mustChangePassword,
    ).toBe(false);
  } finally {
    await employeeContext.dispose();
    await staleContext.dispose();
    if (id)
      sql(
        `DELETE FROM accounts WHERE employee_id = '${id}'; DELETE FROM employees WHERE id = '${id}'`,
      );
  }
});
