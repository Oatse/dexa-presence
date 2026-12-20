import * as fs from 'node:fs/promises';
import type { PinoLogger } from 'nestjs-pino';
import { AppModule } from '../src/app.module';
import { photoRetentionDays } from '../src/common/config';
import { PhotoRetentionService } from '../src/modules/attendance/photo-retention.service';
import { LocalPhotoStore } from '../src/modules/storage/local-photo.store';
import { PrismaService } from '../src/prisma.service';

jest.mock('node:fs/promises', () => ({ unlink: jest.fn() }));
const now = new Date('2026-12-20T01:00:00Z');
const cutoff = new Date(now.getTime() - 90 * 86_400_000);
const old = new Date(cutoff.getTime() - 1);

function setup(dates = [old, now, cutoff]) {
  const rows = dates.map((createdAt, i) => ({
    id: String(i).padStart(4, '0'),
    storageKey: `private-${i}`,
    createdAt,
    deletedAt: null as Date | null,
    latitude: 1,
    longitude: 2,
    accuracyM: 3,
    altitudeM: 4,
    deviceCapturedAt: old,
    fileHash: 'file-hash',
    requestHash: 'request-hash',
    idempotencyKey: `key-${i}`,
  }));
  const findMany = jest.fn(
    (query: {
      where: {
        createdAt: { lt: Date };
        OR?: [
          { createdAt: { gt: Date } },
          { createdAt: Date; id: { gt: string } },
        ];
      };
      take: number;
    }) =>
      Promise.resolve(
        rows
          .filter(
            (row) =>
              !row.deletedAt &&
              row.createdAt < query.where.createdAt.lt &&
              (!query.where.OR ||
                row.createdAt > query.where.OR[0].createdAt.gt ||
                (row.createdAt.getTime() ===
                  query.where.OR[1].createdAt.getTime() &&
                  row.id > query.where.OR[1].id.gt)),
          )
          .sort(
            (a, b) =>
              a.createdAt.getTime() - b.createdAt.getTime() ||
              a.id.localeCompare(b.id),
          )
          .slice(0, query.take),
      ),
  );
  const updateMany = jest.fn(
    ({
      where,
      data,
    }: {
      where: { id: string; deletedAt: null };
      data: Partial<(typeof rows)[number]>;
    }) => {
      const row = rows.find(
        (item) => item.id === where.id && item.deletedAt === null,
      );
      if (row) Object.assign(row, data);
      return Promise.resolve({ count: row ? 1 : 0 });
    },
  );
  const remove = jest
    .fn<Promise<void>, [string]>()
    .mockResolvedValue(undefined);
  const logger = { warn: jest.fn(), error: jest.fn() };
  const service = new PhotoRetentionService(
    {
      attendanceEvidence: { findMany, updateMany },
    } as unknown as PrismaService,
    { remove } as unknown as LocalPhotoStore,
    () => now,
    90,
    logger as unknown as PinoLogger,
  );
  return { service, rows, findMany, updateMany, remove, logger };
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('removes old photos before marking them, clears metadata, preserves replay fields and is repeatable', async () => {
  const { service, rows, remove, updateMany } = setup();
  const recent = structuredClone(rows.slice(1));
  remove.mockImplementation(() => {
    expect(updateMany).not.toHaveBeenCalled();
    expect(rows[0]!.deletedAt).toBeNull();
    return Promise.resolve();
  });
  await service.run();
  expect(remove).toHaveBeenCalledWith('private-0');
  expect(updateMany).toHaveBeenCalledWith({
    where: { id: '0000', deletedAt: null },
    data: {
      deletedAt: now,
      latitude: null,
      longitude: null,
      accuracyM: null,
      altitudeM: null,
      deviceCapturedAt: null,
      fileHash: null,
    },
  });
  expect(rows[0]).toMatchObject({
    deletedAt: now,
    requestHash: 'request-hash',
    idempotencyKey: 'key-0',
    storageKey: 'private-0',
  });
  expect(rows.slice(1)).toEqual(recent);
  await service.run();
  expect(remove).toHaveBeenCalledTimes(1);
  expect(updateMany).toHaveBeenCalledTimes(1);
});

it('treats ENOENT from the local store as already removed', async () => {
  const before = process.env.PHOTO_DIR;
  process.env.PHOTO_DIR = '/private-photos';
  try {
    const store = new LocalPhotoStore();
    jest
      .mocked(fs.unlink)
      .mockRejectedValueOnce(
        Object.assign(new Error('missing'), { code: 'ENOENT' }),
      );
    const { service, remove, rows } = setup();
    remove.mockImplementation((key) => store.remove(key));
    await service.run();
    expect(rows[0]!.deletedAt).toEqual(now);
  } finally {
    if (before === undefined) delete process.env.PHOTO_DIR;
    else process.env.PHOTO_DIR = before;
  }
});

it('leaves a failed deletion untouched, logs only its evidence id and retries next run', async () => {
  const { service, remove, rows, logger, updateMany } = setup();
  const before = structuredClone(rows);
  remove.mockRejectedValueOnce(
    Object.assign(new Error('/secret/path'), { code: 'EACCES' }),
  );
  await service.run();
  expect(rows).toEqual(before);
  expect(updateMany).not.toHaveBeenCalled();
  expect(logger.warn).toHaveBeenCalledWith(
    { evidenceId: '0000' },
    expect.any(String),
  );
  expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('/secret/path');
  await service.run();
  expect(rows[0]!.deletedAt).toEqual(now);
  expect(remove).toHaveBeenCalledTimes(2);
});

it('advances past a full failed batch, including tied creation times', async () => {
  const { service, remove, updateMany, findMany } = setup(
    Array.from({ length: 201 }, () => old),
  );
  remove.mockRejectedValue(new Error('unavailable'));
  await service.run();
  expect(remove).toHaveBeenCalledTimes(201);
  expect(findMany).toHaveBeenCalledTimes(3);
  expect(updateMany).not.toHaveBeenCalled();
});

it('retries marking after the object was removed but the database update failed', async () => {
  const { service, updateMany, rows } = setup();
  updateMany.mockRejectedValueOnce(new Error('database unavailable'));
  await service.run();
  expect(rows[0]!.deletedAt).toBeNull();
  await service.run();
  expect(rows[0]!.deletedAt).toEqual(now);
});

it('skips overlapping runs and releases the guard after a query failure', async () => {
  const { service, findMany } = setup();
  let release!: () => void;
  findMany.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve([]);
      }),
  );
  const pending = service.run();
  await service.run();
  expect(findMany).toHaveBeenCalledTimes(1);
  release();
  await pending;
  findMany.mockRejectedValueOnce(new Error('database unavailable'));
  await expect(service.run()).rejects.toThrow('database unavailable');
  await service.run();
  expect(findMany).toHaveBeenCalledTimes(3);
});

it('runs shortly after boot and daily, catches scheduled failures and clears timers on shutdown', async () => {
  jest.useFakeTimers();
  const { service, logger } = setup();
  const run = jest
    .spyOn(service, 'run')
    .mockRejectedValueOnce(new Error('query failed'))
    .mockResolvedValue(undefined);
  service.onApplicationBootstrap();
  await jest.advanceTimersByTimeAsync(1000);
  expect(run).toHaveBeenCalledTimes(1);
  expect(logger.error).toHaveBeenCalledWith(
    { err: new Error('query failed') },
    'Photo retention run failed; will retry next run',
  );
  await jest.advanceTimersByTimeAsync(86_400_000 - 1000);
  expect(run).toHaveBeenCalledTimes(2);
  service.onModuleDestroy();
  expect(jest.getTimerCount()).toBe(0);
  await jest.advanceTimersByTimeAsync(86_400_000);
  expect(run).toHaveBeenCalledTimes(2);
});

describe('PHOTO_RETENTION_DAYS at boot', () => {
  const previous = process.env.PHOTO_RETENTION_DAYS;
  afterEach(() => {
    if (previous === undefined) delete process.env.PHOTO_RETENTION_DAYS;
    else process.env.PHOTO_RETENTION_DAYS = previous;
  });
  it.each(['0', '-1', 'abc', '', '1.5', 'Infinity', '9007199254740992'])(
    'rejects %s before registering the app',
    (value) => {
      process.env.PHOTO_RETENTION_DAYS = value;
      expect(() => AppModule.register()).toThrow(
        'PHOTO_RETENTION_DAYS must be a positive integer',
      );
    },
  );
  it('defaults to 90 and accepts positive integers', () => {
    delete process.env.PHOTO_RETENTION_DAYS;
    expect(photoRetentionDays()).toBe(90);
    process.env.PHOTO_RETENTION_DAYS = '30';
    expect(photoRetentionDays()).toBe(30);
  });
});
