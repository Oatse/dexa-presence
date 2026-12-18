import { Controller, Get } from '@nestjs/common';
import { EmployeesService } from './employees.service';

@Controller('internal/departments')
export class DepartmentsController {
  constructor(private readonly employees: EmployeesService) {}
  @Get() list() {
    return this.employees.departments();
  }
}
