import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  Query,
} from '@nestjs/common';
import { isUUID } from '../../common/uuid';
import { HistoryService, type HistoryQuery } from './history.service';

@Controller('internal/attendances')
export class HistoryController {
  constructor(private readonly historyService: HistoryService) {}

  @Get('history')
  history(
    @Headers('x-actor-employee-id') actor: string,
    @Query() query: HistoryQuery,
  ) {
    if (!actor || !isUUID(actor))
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    return this.historyService.history(actor, query);
  }
}
