import {
  Inject,
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../../prisma.service';
import { LocalPhotoStore } from '../storage/local-photo.store';
import { CLOCK, type Clock } from './attendance.service';

export const PHOTO_RETENTION_DAYS = 'PHOTO_RETENTION_DAYS';
const day = 86_400_000;

@Injectable()
export class PhotoRetentionService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private running = false;
  private startup?: NodeJS.Timeout;
  private interval?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly photos: LocalPhotoStore,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PHOTO_RETENTION_DAYS) private readonly days: number,
    private readonly logger: PinoLogger,
  ) {}

  onApplicationBootstrap() {
    const run = () => {
      void this.run().catch((err: unknown) => {
        this.logger.error(
          { err },
          'Photo retention run failed; will retry next run',
        );
      });
    };
    this.startup = setTimeout(run, 1000).unref();
    this.interval = setInterval(run, day).unref();
  }

  onModuleDestroy() {
    clearTimeout(this.startup);
    clearInterval(this.interval);
  }

  async run() {
    if (this.running) return;
    this.running = true;
    try {
      const now = this.clock();
      const cutoff = new Date(now.getTime() - this.days * day);
      let last: { id: string; createdAt: Date } | undefined;
      while (true) {
        const rows = await this.prisma.attendanceEvidence.findMany({
          where: {
            deletedAt: null,
            createdAt: { lt: cutoff },
            ...(last && {
              OR: [
                { createdAt: { gt: last.createdAt } },
                { createdAt: last.createdAt, id: { gt: last.id } },
              ],
            }),
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 100,
          select: { id: true, storageKey: true, createdAt: true },
        });
        for (const row of rows) {
          try {
            await this.photos.remove(row.storageKey);
            await this.prisma.attendanceEvidence.updateMany({
              where: { id: row.id, deletedAt: null },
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
          } catch {
            this.logger.warn(
              { evidenceId: row.id },
              'Photo retention failed; will retry next run',
            );
          }
        }
        if (rows.length < 100) break;
        last = rows[rows.length - 1]!;
      }
    } finally {
      this.running = false;
    }
  }
}
