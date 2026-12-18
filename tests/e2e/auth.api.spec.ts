import { type APIResponse } from '@playwright/test';
import {
  test,
  prepareSeed,
  restoreSeed,
  expect,
  auth,
  baseURL,
  gatewayURL,
  login,
  actor,
  cookie,
  employeePassword,
  employeeStatus,
  employeeWhere,
  sql,
} from './support.js';

test.beforeEach(prepareSeed);
test.afterEach(restoreSeed);

type Problem = {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  requestId: string;
};
async function problem(response: APIResponse, status: number, code: string) {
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

test('Swagger is public on the gateway and its UI renders under Helmet', async ({
  request,
  browser,
}) => {
  const html = await request.get(`${gatewayURL}/docs`);
  expect(html.status()).toBe(200);
  expect(html.headers()['content-type']).toContain('text/html');
  const document = await request.get(`${gatewayURL}/docs-json`);
  expect(document.status()).toBe(200);
  const spec = (await document.json()) as { paths: Record<string, unknown> };
  for (const path of ['login', 'me', 'password', 'logout'])
    expect(spec.paths).toHaveProperty(`${auth}/${path}`);
  const page = await browser.newPage();
  try {
    await page.goto(`${gatewayURL}/docs`);
    await expect(
      page.getByRole('heading', { name: 'Dexa Presence API' }),
    ).toBeVisible();
    await expect(
      page.locator('.opblock').filter({ hasText: '/api/v1/auth/' }),
    ).toHaveCount(4);
  } finally {
    await page.context().close();
  }
});

for (const identifier of ['emp-000002', 'EMP-2', 'BuDi@ExAmPlE.CoM']) {
  test(`login with ${identifier} sets a host-only session cookie`, async ({
    request,
  }) => {
    const response = await login(request, identifier);
    expect(await actor(response)).toMatchObject({
      nik: 'EMP-000002',
      role: 'EMPLOYEE',
      mustChangePassword: false,
    });
    const header = response.headers()['set-cookie']!;
    for (const attribute of [
      'HttpOnly',
      'SameSite=Lax',
      'Path=/',
      'Max-Age=43200',
    ])
      expect(header).toContain(attribute);
    expect(header).not.toMatch(/Domain=/i);
    expect((await request.get(`${auth}/me`)).status()).toBe(200);
  });
}

test('wrong, unknown and inactive logins have identical generic failures', async ({
  request,
}) => {
  const wrong = await problem(
    await login(request, 'EMP-2', 'DefinitelyWrong123!'),
    401,
    'INVALID_CREDENTIALS',
  );
  const unknown = await problem(
    await login(request, 'nobody@example.com'),
    401,
    'INVALID_CREDENTIALS',
  );
  employeeStatus('INACTIVE');
  const inactive = await problem(
    await login(request),
    401,
    'INVALID_CREDENTIALS',
  );
  for (const result of [unknown, inactive]) {
    expect(result.requestId).not.toBe(wrong.requestId);
    expect({ ...result, requestId: '' }).toEqual({ ...wrong, requestId: '' });
  }
});

test('forced change allows identity and password mutation, rotates the session and revokes the old cookie', async ({
  request,
  playwright,
}) => {
  sql(`UPDATE accounts SET must_change_password = 1 WHERE ${employeeWhere}`);
  const response = await login(request);
  const before = await actor(response);
  expect(before.mustChangePassword).toBe(true);
  expect(await actor(await request.get(`${auth}/me`))).toMatchObject({
    mustChangePassword: true,
  });
  // Only auth routes exist; all allow forced change. Exercise a protected mutation; the guard restriction has unit coverage.
  await problem(
    await request.patch(`${auth}/password`, { headers: { Origin: baseURL } }),
    403,
    'CSRF_REJECTED',
  );
  const changedPassword = `${employeePassword}-e2e`;
  let changed = false;
  let csrf = before.csrfToken;
  try {
    const rotated = await request.patch(`${auth}/password`, {
      headers: { Origin: baseURL, 'X-CSRF-Token': csrf },
      data: { currentPassword: employeePassword, newPassword: changedPassword },
    });
    expect(rotated.status()).toBe(200);
    changed = true;
    const after = await actor(rotated);
    csrf = after.csrfToken;
    expect(after.mustChangePassword).toBe(false);
    expect(csrf).not.toBe(before.csrfToken);
    expect(cookie(rotated)).not.toBe(cookie(response));
    const old = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { Cookie: cookie(response) },
    });
    try {
      await problem(await old.get(`${auth}/me`), 401, 'UNAUTHENTICATED');
    } finally {
      await old.dispose();
    }
  } finally {
    if (changed) {
      const restored = await request.patch(`${auth}/password`, {
        headers: { Origin: baseURL, 'X-CSRF-Token': csrf },
        data: {
          currentPassword: changedPassword,
          newPassword: employeePassword,
        },
      });
      expect(restored.status()).toBe(200);
    }
  }
});

test('mutations require an allowed Origin and the session CSRF token', async ({
  request,
}) => {
  for (const origin of [undefined, 'https://foreign.example']) {
    await problem(
      await request.post(`${auth}/login`, {
        headers: origin ? { Origin: origin } : {},
        data: { identifier: 'EMP-2', password: employeePassword },
      }),
      403,
      'CSRF_REJECTED',
    );
  }
  const session = await actor(await login(request));
  const rejectedHeaders: Record<string, string>[] = [
    { 'X-CSRF-Token': session.csrfToken },
    { Origin: 'https://foreign.example', 'X-CSRF-Token': session.csrfToken },
    { Origin: baseURL },
    { Origin: baseURL, 'X-CSRF-Token': 'incorrect' },
  ];
  for (const headers of rejectedHeaders)
    await problem(
      await request.patch(`${auth}/password`, { headers, data: {} }),
      403,
      'CSRF_REJECTED',
    );
  expect((await request.get(`${auth}/me`)).status()).toBe(200);
});

test('logout revokes the session even with a stale CSRF token', async ({
  request,
}) => {
  const response = await login(request);
  const previousCookie = cookie(response);
  await problem(
    await request.post(`${auth}/logout`, {
      headers: { Origin: 'https://foreign.example' },
    }),
    403,
    'CSRF_REJECTED',
  );
  expect(
    (
      await request.post(`${auth}/logout`, {
        headers: { Origin: baseURL, 'X-CSRF-Token': 'stale-token' },
      })
    ).status(),
  ).toBe(204);
  await problem(
    await request.get(`${auth}/me`, { headers: { Cookie: previousCookie } }),
    401,
    'UNAUTHENTICATED',
  );
});

test('deactivation rejects an existing session', async ({ request }) => {
  await actor(await login(request));
  employeeStatus('INACTIVE');
  await problem(await request.get(`${auth}/me`), 401, 'UNAUTHENTICATED');
});

test('six failed attempts trigger the account lockout', async ({ request }) => {
  for (let attempt = 0; attempt < 5; attempt++)
    await problem(
      await login(request, 'EMP-2', 'DefinitelyWrong123!'),
      401,
      'INVALID_CREDENTIALS',
    );
  const limited = await login(request, 'EMP-2', 'DefinitelyWrong123!');
  await problem(limited, 429, 'RATE_LIMITED');
  expect(Number(limited.headers()['retry-after'])).toBeGreaterThan(0);
});

test('eleven logins from one IP trigger the gateway limit', async ({
  request,
}) => {
  for (let attempt = 0; attempt < 10; attempt++)
    await actor(await login(request));
  const limited = await login(request);
  await problem(limited, 429, 'RATE_LIMITED');
  expect(Number(limited.headers()['retry-after'])).toBeGreaterThan(0);
});
