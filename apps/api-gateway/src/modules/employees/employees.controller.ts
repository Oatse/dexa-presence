import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  SetMetadata,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type {
  Department,
  Employee,
  EmployeeCreated,
  Paginated,
} from '@dexa/contracts';
import { isUUID } from 'class-validator';
import { InternalClient } from '../../clients/internal.client';
import type { AuthRequest } from '../../common/session.guard';
import { problem, ProblemDto } from '../../common/problem.dto';

const properties = {
  fullName: { type: 'string' as const, minLength: 1, maxLength: 191 },
  workEmail: { type: 'string' as const, format: 'email', maxLength: 191 },
  departmentId: { type: 'string' as const, format: 'uuid' },
  jobTitle: { type: 'string' as const, minLength: 1, maxLength: 191 },
  joinDate: { type: 'string' as const, format: 'date' },
};

// Only UUIDs reach Workforce, so a public id can never name an internal route like `eligible`.
function employeePath(id: string) {
  if (!isUUID(id)) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  return `/employees/${id}`;
}

@ApiTags('Employees')
@ApiCookieAuth('dp_session')
@ApiExtraModels(ProblemDto)
@problem(400, 'VALIDATION_FAILED')
@problem(401, 'UNAUTHENTICATED')
@problem(403, 'FORBIDDEN, CSRF_REJECTED or PASSWORD_CHANGE_REQUIRED')
@problem(404, 'NOT_FOUND')
@problem(409, 'EMAIL_TAKEN')
@problem(429, 'RATE_LIMITED')
@problem(503, 'UPSTREAM_UNAVAILABLE')
@problem(504, 'UPSTREAM_TIMEOUT')
@SetMetadata('auth:role', 'HR_ADMIN')
@Controller()
export class EmployeesController {
  constructor(private readonly client: InternalClient) {}

  @Get('departments')
  @ApiOkResponse({ description: 'Departments ordered by name.' })
  departments(@Req() req: AuthRequest): Promise<Department[]> {
    return this.client.workforce(
      { method: 'GET', path: '/departments' },
      req.id,
    );
  }

  @Get('employees')
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: ['name', 'nik', 'email', 'department', 'joinDate', 'status'],
  })
  @ApiQuery({ name: 'order', required: false, enum: ['asc', 'desc'] })
  @ApiQuery({ name: 'q', required: false, maxLength: 100 })
  @ApiQuery({ name: 'departmentId', required: false, format: 'uuid' })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['ACTIVE', 'INACTIVE', 'ALL'],
  })
  @ApiQuery({ name: 'page', required: false, type: Number, minimum: 1 })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    minimum: 1,
    maximum: 100,
    example: 10,
  })
  @ApiOkResponse({
    description: 'Paginated employee directory including HR administrators.',
  })
  list(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
  ): Promise<Paginated<Employee>> {
    return this.client.workforce(
      { method: 'GET', path: '/employees', params: query },
      req.id,
    );
  }

  @Get('employees/:id')
  @ApiOkResponse({ description: 'Employee.' })
  get(@Req() req: AuthRequest, @Param('id') id: string): Promise<Employee> {
    return this.client.workforce(
      { method: 'GET', path: employeePath(id) },
      req.id,
    );
  }

  @Post('employees')
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: Object.keys(properties),
      properties,
    },
  })
  @ApiCreatedResponse({
    description:
      'Employee and one-time temporaryPassword. Store the password privately; it cannot be retrieved again.',
  })
  create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ): Promise<EmployeeCreated> {
    return this.client.workforce(
      { method: 'POST', path: '/employees', data: body },
      req.id,
    );
  }

  @Patch('employees/:id')
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      minProperties: 1,
      properties,
    },
  })
  @ApiOkResponse({ description: 'Updated employee.' })
  update(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<Employee> {
    return this.client.workforce(
      {
        method: 'PATCH',
        path: employeePath(id),
        data: body,
      },
      req.id,
    );
  }

  @Delete('employees/:id')
  @HttpCode(204)
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiNoContentResponse({
    description: 'Employee deactivated; existing sessions revoked.',
  })
  async deactivate(@Req() req: AuthRequest, @Param('id') id: string) {
    await this.client.workforce(
      { method: 'DELETE', path: employeePath(id) },
      req.id,
    );
  }

  @Post('employees/:id/reset-password')
  @HttpCode(200)
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiOkResponse({
    description:
      'Employee and one-time temporaryPassword; existing sessions are revoked and password change is required at next login.',
  })
  @problem(409, 'EMPLOYEE_INACTIVE')
  resetPassword(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ): Promise<EmployeeCreated> {
    return this.client.workforce(
      { method: 'POST', path: `${employeePath(id)}/reset-password` },
      req.id,
    );
  }

  @Post('employees/:id/activate')
  @HttpCode(200)
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiOkResponse({
    description: 'Reactivated employee; a fresh login is required.',
  })
  activate(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ): Promise<Employee> {
    return this.client.workforce(
      { method: 'POST', path: `${employeePath(id)}/activate` },
      req.id,
    );
  }
}
