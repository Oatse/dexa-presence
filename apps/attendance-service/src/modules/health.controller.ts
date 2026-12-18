import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  health() {
    // shortcut: checks process readiness only; add database health when Prisma lands in 2.1.
    return { status: 'ok', service: 'attendance' };
  }
}
