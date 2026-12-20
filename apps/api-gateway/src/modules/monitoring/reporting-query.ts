import { BadRequestException } from '@nestjs/common';
import { isUUID } from 'class-validator';

export const invalidQuery = () =>
  new BadRequestException({ code: 'VALIDATION_FAILED' });
export function reportingQuery(
  query: Record<string, unknown>,
  allowed: string[],
  statuses: string[],
  sortKeys: string[] = [],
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
    (values.status !== undefined && !statuses.includes(values.status)) ||
    (values.sort !== undefined && !sortKeys.includes(values.sort)) ||
    (values.order !== undefined &&
      (values.sort === undefined || !['asc', 'desc'].includes(values.order)))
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
