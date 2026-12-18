import type { Request, Response } from 'express';

export function sessionToken(req: Request): string | undefined {
  const cookies = (req.headers.cookie ?? '').split(';');
  const value = cookies.find((cookie) =>
    cookie.trim().startsWith('dp_session='),
  );
  const token = value?.trim().slice('dp_session='.length);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : undefined;
}

export function sessionCookie(res: Response, secure: boolean, token?: string) {
  const options = {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure,
  };
  if (token)
    res.cookie('dp_session', token, { ...options, maxAge: 43200 * 1000 });
  else res.clearCookie('dp_session', options);
}
