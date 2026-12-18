import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma.service';
import { LocalPhotoStore } from '../storage/local-photo.store';
import { durationSeconds, Session, status, workDate } from './attendance.rules';
import { normalizePhoto } from './photo';

export const CLOCK = Symbol('CLOCK');
export type Clock = () => Date;

// A DATE column round-trips through Prisma as UTC midnight of that date.
const dateColumn = (date: string) => new Date(`${date}T00:00:00.000Z`);
const receipt = (attendanceId: string, occurredAt: Date) => ({
  attendanceId,
  type: 'CHECK_IN' as const,
  occurredAt,
});

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly photos: LocalPhotoStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async checkIn(
    employeeId: string,
    idempotencyKey: string,
    photo: Buffer,
    now = this.clock(),
  ) {
    const requestHash = createHash('sha256')
      .update('CHECK_IN:')
      .update(photo)
      .digest('hex');
    // Key first: a retry, even after midnight, must replay rather than re-evaluate eligibility.
    const replayed = await this.replay(idempotencyKey, employeeId, requestHash);
    if (replayed) return replayed;
    const date = dateColumn(workDate(now));
    if (
      await this.prisma.attendance.findUnique({
        where: { employeeId_workDate: { employeeId, workDate: date } },
      })
    )
      throw new ConflictException({ code: 'ALREADY_CHECKED_IN' });
    const normalized = await normalizePhoto(photo);
    const fileHash = createHash('sha256').update(normalized).digest('hex');
    const storageKey = randomUUID();
    await this.photos.put(storageKey, normalized);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const attendance = await tx.attendance.create({
          data: { employeeId, workDate: date, checkInAt: now },
        });
        await tx.attendanceEvidence.create({
          data: {
            attendanceId: attendance.id,
            type: 'CHECK_IN',
            storageKey,
            fileSize: normalized.length,
            idempotencyKey,
            requestHash,
            fileHash,
          },
        });
        return attendance;
      });
      return receipt(row.id, row.checkInAt);
    } catch (error) {
      await this.photos.remove(storageKey).catch((cleanup: unknown) => {
        this.logger.error({ err: cleanup, storageKey }, 'Orphan photo left');
      });
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // A concurrent request with the same key may have won; otherwise today's row already exists.
        const winner = await this.replay(
          idempotencyKey,
          employeeId,
          requestHash,
        );
        if (winner) return winner;
        throw new ConflictException({ code: 'ALREADY_CHECKED_IN' });
      }
      throw error;
    }
  }

  private async replay(key: string, employeeId: string, requestHash: string) {
    const evidence = await this.prisma.attendanceEvidence.findUnique({
      where: { idempotencyKey: key },
      include: { attendance: true },
    });
    if (!evidence) return null;
    if (
      evidence.attendance.employeeId !== employeeId ||
      evidence.type !== 'CHECK_IN' ||
      evidence.requestHash !== requestHash
    )
      throw new ConflictException({ code: 'IDEMPOTENCY_CONFLICT' });
    return receipt(evidence.attendance.id, evidence.attendance.checkInAt);
  }

  checkOut(employeeId: string, now = this.clock()) {
    const where = { employeeId, workDate: dateColumn(workDate(now)) };
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.attendance.updateMany({
        where: { ...where, checkOutAt: null },
        data: { checkOutAt: now },
      });
      const row = await tx.attendance.findUnique({
        where: { employeeId_workDate: where },
      });
      // An open row here means its check-in committed after this update ran.
      if (count === 0 || !row)
        throw new ConflictException({
          code: row?.checkOutAt ? 'ALREADY_CHECKED_OUT' : 'NOT_CHECKED_IN',
        });
      return row;
    });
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
