import type { AttendanceDetail, AuthResponse } from '@dexa/contracts';
import { QueryClient, queryOptions } from '@tanstack/react-query';

export const meKey = ['me'] as const;
export const queryClient = new QueryClient({
  defaultOptions: {
    // Let fetch fail offline so screens offer retry instead of pausing on a skeleton.
    queries: { retry: false, staleTime: 60_000, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public requestId: string,
    public retryAfter?: number,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export async function api<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers = new Headers({
    ...options.headers,
    Accept: 'application/json',
  });
  // The browser sets the multipart boundary itself.
  if (options.body !== undefined && !(options.body instanceof FormData))
    headers.set('Content-Type', 'application/json');
  const session = queryClient.getQueryData<AuthResponse | null>(meKey);
  if (method !== 'GET' && session)
    headers.set('X-CSRF-Token', session.csrfToken);
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers,
    credentials: 'same-origin',
    body:
      options.body instanceof FormData || options.body === undefined
        ? options.body
        : JSON.stringify(options.body),
    signal: options.signal,
  });
  await checkResponse(response, path);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function apiBlob(
  path: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const response = await fetch(`/api/v1${path}`, {
    credentials: 'same-origin',
    headers: { Accept: 'image/jpeg' },
    signal,
  });
  await checkResponse(response, path);
  return response.blob();
}

/** Shared by the photo viewer and HR detail, so opening one after the other reuses the fetch. */
export const attendanceDetailQuery = (attendanceId: string) =>
  queryOptions({
    queryKey: ['attendance', 'detail', attendanceId],
    queryFn: ({ signal }) =>
      api<AttendanceDetail>(`/attendances/${attendanceId}`, { signal }),
  });

async function checkResponse(response: Response, path: string) {
  if (!response.ok) {
    const problem: unknown = await response.json().catch(() => null);
    const fields =
      typeof problem === 'object' && problem !== null ? problem : {};
    const code =
      'code' in fields && typeof fields.code === 'string'
        ? fields.code
        : 'INTERNAL_ERROR';
    const requestId =
      'requestId' in fields && typeof fields.requestId === 'string'
        ? fields.requestId
        : (response.headers.get('X-Request-Id') ?? '—');
    const retry = response.headers.get('Retry-After');
    const seconds =
      retry === null
        ? undefined
        : /^\d+$/.test(retry)
          ? Number(retry)
          : Math.max(0, (Date.parse(retry) - Date.now()) / 1000);
    // Any other 401 means the session is gone, even one without a problem body.
    if (
      response.status === 401 &&
      path !== '/auth/login' &&
      !(path === '/auth/password' && code === 'INVALID_CREDENTIALS')
    ) {
      if (path !== '/auth/me')
        await queryClient.cancelQueries({ queryKey: meKey });
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'me',
      });
      queryClient.setQueryData(meKey, null);
    }
    throw new ApiError(
      response.status,
      code,
      requestId,
      Number.isFinite(seconds) ? seconds : undefined,
    );
  }
}
