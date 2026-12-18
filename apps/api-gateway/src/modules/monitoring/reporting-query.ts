import { BadRequestException } from '@nestjs/common';
import { isUUID } from 'class-validator';

export const invalidQuery = () =>
  new BadRequestException({ code: 'VALIDATION_FAILED' });
export function reportingQuery(
  query: Record<string, unknown>,
  allowed: string[],
  statuses: string[],
) {
  if (
    Object.keys(query).some((key) => !allowed.includes(key)) ||
    Object.values(query).some((value) => typeof value !== 'string')
  )
    throw invalidQuery();
  const values = query as Record<string, string>;
  if (
    (values.q?.trim().length ?? 0) > 100 ||
    (values.departmentId !== undefined && !isUUID(values.departmentId)) ||
    (values.status !== undefined && !statuses.includes(values.status))
  )
    throw invalidQuery();
  const page = Number(values.page ?? '1');
  const limit = Number(values.limit ?? '10');
  if (
    !/^\d+$/.test(values.page ?? '1') ||
    !/^\d+$/.test(values.limit ?? '10') ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    limit < 1 ||
    limit > 100 ||
    !Number.isSafeInteger((page - 1) * limit)
  )
    throw invalidQuery();
  return { values, page, limit };
}

export function emptyHistoryRange(values: Record<string, string>) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
  const to = values.to ?? today;
  const parse = (value: string) => {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      value < '1000-01-01' ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      throw invalidQuery();
    return Date.parse(value);
  };
  const end = parse(to);
  const from =
    values.from ?? new Date(end - 29 * 86400000).toISOString().slice(0, 10);
  const span = (end - parse(from)) / 86400000;
  if (span < 0 || span >= 366) throw invalidQuery();
  return { from, to };
}
