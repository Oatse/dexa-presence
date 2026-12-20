import { BadRequestException } from '@nestjs/common';

const invalid = () => new BadRequestException({ code: 'VALIDATION_FAILED' });
const fields = [
  'latitude',
  'longitude',
  'accuracyM',
  'altitudeM',
  'deviceCapturedAt',
];
function number(value: unknown, min: number, max: number, decimals: number) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    throw invalid();
  return Number(value.toFixed(decimals)) || 0;
}

/** Keep this boundary validator and its cases in sync with the other attendance app. */
export function parseLocation(raw: unknown) {
  if (raw === undefined)
    throw new BadRequestException({ code: 'LOCATION_REQUIRED' });
  if (typeof raw !== 'string' || Buffer.byteLength(raw, 'utf8') > 1024)
    throw invalid();
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    throw invalid();
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalid();
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some((key) => !fields.includes(key))) throw invalid();
  const latitude = number(data.latitude, -90, 90, 6);
  const longitude = number(data.longitude, -180, 180, 6);
  const accuracyM = number(data.accuracyM, 0, 1000000, 2);
  const altitudeM =
    data.altitudeM == null ? null : number(data.altitudeM, -12000, 100000, 2);
  let deviceCapturedAt: string | null = null;
  if (data.deviceCapturedAt != null) {
    if (
      typeof data.deviceCapturedAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(
        data.deviceCapturedAt,
      )
    )
      throw invalid();
    const normalized = data.deviceCapturedAt.replace(
      /(?:\.(\d+))?Z$/,
      (_match, fraction: string | undefined) =>
        `.${(fraction ?? '').padEnd(3, '0').slice(0, 3)}Z`,
    );
    const date = new Date(normalized);
    if (
      !Number.isFinite(date.getTime()) ||
      date.getUTCFullYear() < 1000 ||
      date.toISOString() !== normalized
    )
      throw invalid();
    deviceCapturedAt = date.toISOString();
  }
  return { latitude, longitude, accuracyM, altitudeM, deviceCapturedAt };
}

export type AttendanceLocation = ReturnType<typeof parseLocation>;
