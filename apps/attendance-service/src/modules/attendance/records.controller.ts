import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { RecordsService } from './records.service';

@Controller('internal/attendances')
export class RecordsController {
  constructor(private readonly records: RecordsService) {}

  @Post('records')
  @HttpCode(200)
  list(@Query() query: Record<string, unknown>, @Body() body: unknown) {
    return this.records.list(query, body);
  }

  @Get(':id')
  detail(
    @Param('id') id: string,
    @Headers('x-actor-employee-id') actor: string,
    @Headers('x-actor-role') role: string,
  ) {
    return this.records.detail(id, actor, role);
  }
}
