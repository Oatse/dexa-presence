import { BadRequestException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseLocation } from '../src/modules/attendance/location';

const location = {
  latitude: -6.2550114,
  longitude: 106.7990874,
  accuracyM: 12.345,
};
const valid = JSON.stringify(location);
const canonical = {
  latitude: -6.255011,
  longitude: 106.799087,
  accuracyM: 12.35,
  altitudeM: null,
  deviceCapturedAt: null,
};

it('canonicalizes required metadata without coercion, with inclusive ranges and fixed key order', () => {
  expect(() => parseLocation(undefined)).toThrow(
    new BadRequestException({ code: 'LOCATION_REQUIRED' }),
  );
  expect(parseLocation(valid)).toEqual(canonical);
  expect(
    JSON.stringify(
      parseLocation(
        JSON.stringify({
          accuracyM: 12.345,
          longitude: 106.7990874,
          latitude: -6.2550114,
        }),
      ),
    ),
  ).toBe(JSON.stringify(canonical));
  expect(
    parseLocation(
      JSON.stringify({
        ...location,
        altitudeM: 55.126,
        deviceCapturedAt: '2026-12-17T11:02:40Z',
      }),
    ),
  ).toEqual({
    ...canonical,
    altitudeM: 55.13,
    deviceCapturedAt: '2026-12-17T11:02:40.000Z',
  });
  for (const [latitude, longitude, accuracyM, altitudeM] of [
    [-90, -180, 0, -12000],
    [90, 180, 1000000, 100000],
  ])
    expect(
      parseLocation(
        JSON.stringify({ latitude, longitude, accuracyM, altitudeM }),
      ),
    ).toMatchObject({ latitude, longitude, accuracyM, altitudeM });
  for (const deviceCapturedAt of [
    '1000-01-01T00:00:00Z',
    '9999-12-31T23:59:59.999Z',
    '2024-02-29T11:02:40.123456Z',
  ])
    expect(
      parseLocation(JSON.stringify({ ...location, deviceCapturedAt }))
        ?.deviceCapturedAt,
    ).toBe(new Date(deviceCapturedAt).toISOString());
  expect(parseLocation(valid.padEnd(1024))).toEqual(canonical);
  expect(
    parseLocation(
      JSON.stringify({ latitude: -0, longitude: -0.0000001, accuracyM: 0 }),
    ),
  ).toMatchObject({ latitude: 0, longitude: 0 });
});

it.each([
  '',
  'null',
  '[]',
  '{}',
  'true',
  '{',
  5,
  [],
  JSON.stringify({ latitude: 0, longitude: 0 }),
  JSON.stringify({ latitude: 0, accuracyM: 0 }),
  JSON.stringify({ longitude: 0, accuracyM: 0 }),
  ...['latitude', 'longitude', 'accuracyM'].flatMap((key) =>
    [null, '1', true, [], {}].map((value) =>
      JSON.stringify({ ...location, [key]: value }),
    ),
  ),
  ...[
    { latitude: 90.000001 },
    { latitude: -90.000001 },
    { longitude: 180.000001 },
    { longitude: -180.000001 },
    { accuracyM: -0.001 },
    { accuracyM: 1000000.001 },
    { altitudeM: -12000.001 },
    { altitudeM: 100000.001 },
    { altitudeM: '2' },
    { employeeId: 'forged' },
    { checkInAt: 'forged' },
  ].map((extra) => JSON.stringify({ ...location, ...extra })),
  ...[
    '2026-02-30T00:00:00Z',
    '2026-12-17T24:00:00Z',
    '2026-12-17',
    '2026-12-17T11:00:00+00:00',
    '0999-12-31T23:59:59Z',
    '+010000-01-01T00:00:00Z',
    'bad',
    4,
    true,
  ].map((deviceCapturedAt) =>
    JSON.stringify({ ...location, deviceCapturedAt }),
  ),
  '{"latitude":1e999,"longitude":0,"accuracyM":0}',
  valid.padEnd(1025),
  valid + ' '.repeat(1024),
])(
  'rejects malformed location case %# with a generic validation error',
  (raw) => {
    expect(() => parseLocation(raw)).toThrow(
      new BadRequestException({ code: 'VALIDATION_FAILED' }),
    );
  },
);

it('keeps the gateway and attendance location validators identical', () => {
  expect(
    readFileSync(
      resolve(
        __dirname,
        '../../api-gateway/src/modules/attendance/location.ts',
      ),
      'utf8',
    ),
  ).toBe(
    readFileSync(
      resolve(__dirname, '../src/modules/attendance/location.ts'),
      'utf8',
    ),
  );
});
