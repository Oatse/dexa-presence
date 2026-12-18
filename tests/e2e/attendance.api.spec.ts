import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { APIRequestContext } from '@playwright/test';
import type {
  AttendanceToday,
  CheckInReceipt,
} from '../../packages/contracts/src/index.js';
import {
  test,
  prepareSeed,
  restoreSeed,
  resetAttendance,
  photoCount,
  expect,
  baseURL,
  login,
  actor,
  problem,
  hrPassword,
} from './support.js';

const synthetic = readFileSync(
  new URL('./fixtures/synthetic.jpg', import.meta.url),
);

test.beforeEach(() => {
  prepareSeed();
  resetAttendance();
});
test.afterEach(restoreSeed);

async function signIn(
  request: APIRequestContext,
  ...credentials: [identifier?: string, password?: string]
) {
  const { csrfToken } = await actor(await login(request, ...credentials));
  return (buffer: Buffer, key: string = randomUUID(), action = 'check-in') =>
    request.post(`/api/v1/attendances/${action}`, {
      headers: {
        Origin: baseURL,
        'X-CSRF-Token': csrfToken,
        'Idempotency-Key': key,
      },
      multipart: {
        photo: { name: 'photo.jpg', mimeType: 'image/jpeg', buffer },
      },
    });
}

test('check-in stores one photo, replays the same key and rejects reuse', async ({
  request,
}) => {
  const checkIn = await signIn(request);
  const before = (await (
    await request.get('/api/v1/attendances/me/today')
  ).json()) as AttendanceToday;
  expect(before).toMatchObject({ status: 'BELUM_ABSEN', checkInAt: null });

  const key = randomUUID();
  const first = await checkIn(synthetic, key);
  expect(first.status()).toBe(201);
  const receipt = (await first.json()) as CheckInReceipt;
  expect(receipt.attendanceId).toMatch(/^[a-f0-9-]{36}$/);
  expect(receipt.type).toBe('CHECK_IN');
  expect(Date.parse(receipt.occurredAt)).not.toBeNaN();
  expect(photoCount()).toBe(1);

  const replay = await checkIn(synthetic, key);
  expect(replay.status()).toBe(201);
  expect(await replay.json()).toEqual(receipt);
  expect(photoCount()).toBe(1);

  const changed = Buffer.concat([synthetic, Buffer.from([0])]);
  await problem(await checkIn(changed, key), 409, 'IDEMPOTENCY_CONFLICT');
  await problem(await checkIn(synthetic), 409, 'ALREADY_CHECKED_IN');
  expect(photoCount()).toBe(1);

  const today = (await (
    await request.get('/api/v1/attendances/me/today')
  ).json()) as AttendanceToday;
  expect(today).toMatchObject({
    status: 'SEDANG_BEKERJA',
    checkInAt: receipt.occurredAt,
    checkOutAt: null,
  });
});

test('another employee cannot replay someone else’s key', async ({
  playwright,
  request,
}) => {
  const key = randomUUID();
  expect((await (await signIn(request))(synthetic, key)).status()).toBe(201);
  const other = await playwright.request.newContext({ baseURL });
  try {
    const checkIn = await signIn(other, 'hr@example.com', hrPassword);
    const body = await problem(
      await checkIn(synthetic, key),
      409,
      'IDEMPOTENCY_CONFLICT',
    );
    expect(JSON.stringify(body)).not.toContain('attendanceId');
  } finally {
    await other.dispose();
  }
  expect(photoCount()).toBe(1);
});

test('rejects oversized, non-JPEG and missing uploads without storing files', async ({
  request,
}) => {
  const checkIn = await signIn(request);
  await problem(
    await checkIn(Buffer.alloc(3 * 1024 * 1024 + 1, 0xff)),
    413,
    'FILE_TOO_LARGE',
  );
  await problem(
    await checkIn(Buffer.from('not an image, just synthetic text')),
    415,
    'UNSUPPORTED_IMAGE',
  );
  await problem(
    await checkIn(synthetic.subarray(0, synthetic.length / 2)),
    415,
    'UNSUPPORTED_IMAGE',
  );
  await problem(
    await checkIn(synthetic, 'not-a-uuid'),
    400,
    'VALIDATION_FAILED',
  );
  expect(photoCount()).toBe(0);
  const today = (await (
    await request.get('/api/v1/attendances/me/today')
  ).json()) as AttendanceToday;
  expect(today.status).toBe('BELUM_ABSEN');
});

test('checkout requires check-in, stores evidence and replays the original receipt', async ({
  request,
}) => {
  const submit = await signIn(request);
  await problem(
    await submit(synthetic, randomUUID(), 'check-out'),
    409,
    'NOT_CHECKED_IN',
  );
  expect(photoCount()).toBe(0);
  const checkIn = await submit(synthetic);
  expect(checkIn.status()).toBe(201);
  const entered = (await checkIn.json()) as CheckInReceipt;
  const key = randomUUID();
  const out = await submit(synthetic, key, 'check-out');
  expect(out.status()).toBe(201);
  const receipt = (await out.json()) as {
    attendanceId: string;
    type: string;
    occurredAt: string;
  };
  expect(receipt).toEqual({
    attendanceId: entered.attendanceId,
    type: 'CHECK_OUT',
    occurredAt: expect.any(String),
  });
  expect(Date.parse(receipt.occurredAt)).toBeGreaterThanOrEqual(
    Date.parse(entered.occurredAt),
  );
  const replay = await submit(synthetic, key, 'check-out');
  expect(replay.status()).toBe(201);
  expect(await replay.json()).toEqual(receipt);
  await problem(
    await submit(synthetic, randomUUID(), 'check-out'),
    409,
    'ALREADY_CHECKED_OUT',
  );
  expect(photoCount()).toBe(2);
  const today = (await (
    await request.get('/api/v1/attendances/me/today')
  ).json()) as AttendanceToday;
  expect(today).toMatchObject({
    status: 'SELESAI',
    checkInAt: entered.occurredAt,
    checkOutAt: receipt.occurredAt,
  });
});
