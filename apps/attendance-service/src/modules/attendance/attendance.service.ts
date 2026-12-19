import { createHash, randomUUID } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma.service';
import { LocalPhotoStore } from '../storage/local-photo.store';
import { durationSeconds, Session, status, workDate } from './attendance.rules';
import { parseLocation, type AttendanceLocation } from './location';
import { normalizePhoto } from './photo';

export const CLOCK = Symbol('CLOCK');
export type Clock = () => Date;

// A DATE column round-trips through Prisma as UTC midnight of that date.
const dateColumn = (date: string) => new Date(`${date}T00:00:00.000Z`);
type Action = 'CHECK_IN' | 'CHECK_OUT';
const receipt = (
  type: Action,
  row: { id: string; checkInAt: Date; checkOutAt: Date | null },
) => ({
  attendanceId: row.id,
  type,
  occurredAt: type === 'CHECK_IN' ? row.checkInAt : row.checkOutAt!,
});

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly photos: LocalPhotoStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  checkIn(
    employeeId: string,
    key: string,
    photo: Buffer,
    now = this.clock(),
    location: AttendanceLocation | null = null,
  ) {
    return this.submit('CHECK_IN', employeeId, key, photo, now, location);
  }

  checkOut(
    employeeId: string,
    key: string,
    photo: Buffer,
    now = this.clock(),
    location: AttendanceLocation | null = null,
  ) {
    return this.submit('CHECK_OUT', employeeId, key, photo, now, location);
  }

  private async submit(
    type: Action,
    employeeId: string,
    idempotencyKey: string,
    photo: Buffer,
    now: Date,
    location: AttendanceLocation | null,
  ) {
    location = parseLocation(
      location === null ? undefined : JSON.stringify(location),
    );
    // A separate prefix frames metadata while preserving the exact legacy no-location formula.
    const requestHash = createHash('sha256')
      .update(
        location === null
          ? `${type}:`
          : `location:v1:${JSON.stringify(location)}\0${type}:`,
      )
      .update(photo)
      .digest('hex');
    // Key first: a retry, even after midnight, must replay rather than re-evaluate eligibility.
    const replayed = await this.replay(
      idempotencyKey,
      employeeId,
      type,
      requestHash,
    );
    if (replayed) return replayed;
    const where = { employeeId, workDate: dateColumn(workDate(now)) };
    const current = await this.prisma.attendance.findUnique({
      where: { employeeId_workDate: where },
    });
    if (type === 'CHECK_IN' ? current : !current || current.checkOutAt)
      return this.conflict(
        idempotencyKey,
        employeeId,
        type,
        requestHash,
        where,
      );
    const normalized = await normalizePhoto(photo);
    const fileHash = createHash('sha256').update(normalized).digest('hex');
    const storageKey = randomUUID();
    await this.photos.put(storageKey, normalized);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        let attendance;
        if (type === 'CHECK_IN') {
          attendance = await tx.attendance.create({
            data: { ...where, checkInAt: now },
          });
        } else {
          const { count } = await tx.attendance.updateMany({
            where: { ...where, checkOutAt: null },
            data: { checkOutAt: now },
          });
          if (count !== 1) throw new ConflictException();
          attendance = await tx.attendance.findUniqueOrThrow({
            where: { employeeId_workDate: where },
          });
        }
        await tx.attendanceEvidence.create({
          data: {
            attendanceId: attendance.id,
            type,
            storageKey,
            fileSize: normalized.length,
            idempotencyKey,
            requestHash,
            fileHash,
            ...(location === null
              ? {}
              : {
                  ...location,
                  deviceCapturedAt:
                    location.deviceCapturedAt === null
                      ? null
                      : new Date(location.deviceCapturedAt),
                }),
          },
        });
        return attendance;
      });
      return receipt(type, row);
    } catch (error) {
      const knownConflict =
        error instanceof ConflictException ||
        (error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002');
      let committed;
      if (!knownConflict) {
        try {
          committed = await this.prisma.attendanceEvidence.findUnique({
            where: { idempotencyKey },
            include: { attendance: true },
          });
        } catch {
          // shortcut: orphan sweep deferred to retention (6.2).
          this.logger.error(
            { storageKey },
            'Photo commit reconciliation failed',
          );
          throw error;
        }
        if (committed?.storageKey === storageKey) {
          if (
            committed.attendance.employeeId !== employeeId ||
            committed.type !== type ||
            committed.requestHash !== requestHash
          )
            throw new ConflictException({ code: 'IDEMPOTENCY_CONFLICT' });
          return receipt(committed.type, committed.attendance);
        }
      }
      await this.photos.remove(storageKey).catch((cleanup: unknown) => {
        this.logger.error({ err: cleanup, storageKey }, 'Orphan photo left');
      });
      // Another request with this key committed first (e.g. this one lost a deadlock): replay or reject like any conflict.
      if (knownConflict || committed)
        return this.conflict(
          idempotencyKey,
          employeeId,
          type,
          requestHash,
          where,
        );
      throw error;
    }
  }

  // A request with the same key may have committed since the first lookup; it wins over the conflict.
  private async conflict(
    key: string,
    employeeId: string,
    type: Action,
    requestHash: string,
    where: { employeeId: string; workDate: Date },
  ) {
    const winner = await this.replay(key, employeeId, type, requestHash);
    if (winner) return winner;
    const row =
      type === 'CHECK_OUT'
        ? await this.prisma.attendance.findUnique({
            where: { employeeId_workDate: where },
          })
        : null;
    throw new ConflictException({
      code:
        type === 'CHECK_IN'
          ? 'ALREADY_CHECKED_IN'
          : row?.checkOutAt
            ? 'ALREADY_CHECKED_OUT'
            : 'NOT_CHECKED_IN',
    });
  }

  private async replay(
    key: string,
    employeeId: string,
    type: Action,
    requestHash: string,
  ) {
    const evidence = await this.prisma.attendanceEvidence.findUnique({
      where: { idempotencyKey: key },
      include: { attendance: true },
    });
    if (!evidence) return null;
    if (
      evidence.attendance.employeeId !== employeeId ||
      evidence.type !== type ||
      evidence.requestHash !== requestHash
    )
      throw new ConflictException({ code: 'IDEMPOTENCY_CONFLICT' });
    return receipt(type, evidence.attendance);
  }

  async todayBatch(employeeIds: string[], now = this.clock()) {
    const today = workDate(now);
    const rows = await this.prisma.attendance.findMany({
      where: { employeeId: { in: employeeIds }, workDate: dateColumn(today) },
      include: {
        evidences: { where: { deletedAt: null }, select: { type: true } },
      },
    });
    return {
      workDate: today,
      rows: rows.map((row) => ({
        employeeId: row.employeeId,
        attendanceId: row.id,
        status: status({ ...row, workDate: today }, today),
        checkInAt: row.checkInAt,
        checkOutAt: row.checkOutAt,
        durationSeconds: durationSeconds({ ...row, workDate: today }),
        evidence: row.evidences.map((evidence) => evidence.type),
      })),
    };
  }

  async evidence(
    id: string,
    type: 'CHECK_IN' | 'CHECK_OUT',
    actorId: string,
    role: string,
  ) {
    if (!['HR_ADMIN', 'EMPLOYEE'].includes(role) || !actorId)
      throw new NotFoundException({ code: 'NOT_FOUND' });
    const evidence = await this.prisma.attendanceEvidence.findFirst({
      where: {
        attendanceId: id,
        type,
        deletedAt: null,
        attendance: role === 'HR_ADMIN' ? undefined : { employeeId: actorId },
      },
    });
    if (!evidence) throw new NotFoundException({ code: 'NOT_FOUND' });
    try {
      return await this.photos.read(evidence.storageKey);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new NotFoundException({ code: 'NOT_FOUND' });
      throw error;
    }
  }

  async today(employeeId: string, now = this.clock()) {
    const today = workDate(now);
    const row = await this.prisma.attendance.findUnique({
      where: {
        employeeId_workDate: { employeeId, workDate: dateColumn(today) },
      },
    });
    const session: Session | null = row && { ...row, workDate: today };
    return {
      workDate: today,
      status: status(session, today),
      checkInAt: row?.checkInAt ?? null,
      checkOutAt: row?.checkOutAt ?? null,
      durationSeconds: session && durationSeconds(session),
    };
  }
}
