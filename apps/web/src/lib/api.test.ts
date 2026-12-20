import type { AuthResponse } from '@dexa/contracts';
import { describe, expect, it, vi } from 'vitest';
import { api, apiBlob, ApiError, meKey, queryClient } from './api';
import { errorMessage } from './errors';

const actor: AuthResponse = {
  employeeId: 'synthetic-id',
  nik: 'EMP-000001',
  fullName: 'Pengguna Uji',
  joinDate: '2020-01-01',
  role: 'EMPLOYEE',
  mustChangePassword: false,
  csrfToken: 'synthetic-csrf',
};

describe('API client', () => {
  it('uses same-origin JSON and CSRF only for mutations, reading the latest cache', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fetchMock);
    queryClient.setQueryData(meKey, actor);
    await api('/auth/me');
    queryClient.setQueryData(meKey, { ...actor, csrfToken: 'rotated' });
    await api('/auth/password', {
      method: 'PATCH',
      body: { newPassword: 'example' },
    });
    const first = fetchMock.mock.calls[0] as [string, RequestInit];
    const second = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(first[0]).toBe('/api/v1/auth/me');
    expect(first[1].credentials).toBe('same-origin');
    expect(new Headers(first[1].headers).has('X-CSRF-Token')).toBe(false);
    expect(new Headers(second[1].headers).get('X-CSRF-Token')).toBe('rotated');
    expect(second[1].body).toBe('{"newPassword":"example"}');
  });
  it('lets the browser set the multipart type and sends extra headers', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fetchMock);
    queryClient.setQueryData(meKey, actor);
    const body = new FormData();
    await api('/attendances/check-in', {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': 'synthetic-key' },
    });
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    const headers = new Headers(init.headers);
    expect(init.body).toBe(body);
    expect(headers.has('Content-Type')).toBe(false);
    expect(headers.get('Idempotency-Key')).toBe('synthetic-key');
    expect(headers.get('X-CSRF-Token')).toBe('synthetic-csrf');
  });
  it('parses problem details and Retry-After', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ code: 'RATE_LIMITED', requestId: 'request-test' }),
            { status: 429, headers: { 'Retry-After': '121' } },
          ),
        ),
    );
    await expect(api('/auth/login', { method: 'POST' })).rejects.toEqual(
      new ApiError(429, 'RATE_LIMITED', 'request-test', 121),
    );
    expect(
      errorMessage(new ApiError(429, 'RATE_LIMITED', 'request-test', 121)),
    ).toContain('3 menit');
  });
  it('falls back for malformed problems', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('unavailable', { status: 503 })),
    );
    await expect(api('/auth/me')).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 503,
    });
  });
  it('clears session-specific data only for UNAUTHENTICATED', async () => {
    queryClient.setQueryData(meKey, actor);
    queryClient.setQueryData(['private'], 'private data');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), {
          status: 401,
        }),
      ),
    );
    await expect(api('/private')).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(queryClient.getQueryData(meKey)).toBeNull();
    expect(queryClient.getQueryData(['private'])).toBeUndefined();
  });
});

it.each([
  ['JSON', api, '/attendances/private'],
  ['photo', apiBlob, '/attendances/private'],
  ['password', api, '/auth/password'],
] as const)(
  'ends a session on a protected 401 without a problem body (%s)',
  async (_, request, path) => {
    queryClient.setQueryData(meKey, actor);
    queryClient.setQueryData(['private'], 'private data');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('Unauthorized', { status: 401 })),
    );
    await expect(request(path)).rejects.toMatchObject({
      status: 401,
    });
    expect(queryClient.getQueryData(meKey)).toBeNull();
    expect(queryClient.getQueryData(['private'])).toBeUndefined();
  },
);

it.each([
  [
    'LOCATION_REQUIRED',
    'Lokasi perangkat wajib untuk absen. Izinkan akses lokasi lalu coba lagi.',
  ],
  ['NOT_YET_JOINED', 'Absensi baru bisa dilakukan mulai tanggal bergabung.'],
])('translates attendance error %s', (code, message) => {
  expect(errorMessage(new ApiError(400, code, 'synthetic-request'))).toBe(
    message,
  );
});
