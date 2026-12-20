import { RecordsController } from '../src/modules/attendance/records.controller';
import { EmployeesController } from '../src/modules/employees/employees.controller';
import { HistoryController } from '../src/modules/attendance/history.controller';
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { OpenAPIObject } from '@nestjs/swagger';
import request from 'supertest';
import { InternalClient } from '../src/clients/internal.client';
import { GATEWAY_CONFIG } from '../src/common/config';
import { configureApp } from '../src/common/configure-app';
import { AttendanceController } from '../src/modules/attendance/attendance.controller';
import { MonitoringController } from '../src/modules/monitoring/monitoring.controller';
import { AuthController } from '../src/modules/auth/auth.controller';

describe('Swagger configuration', () => {
  let app: INestApplication;
  const original = process.env.DOCS_ENABLED;
  afterEach(async () => {
    await app?.close();
    if (original === undefined) delete process.env.DOCS_ENABLED;
    else process.env.DOCS_ENABLED = original;
  });
  async function start(enabled?: string) {
    if (enabled === undefined) delete process.env.DOCS_ENABLED;
    else process.env.DOCS_ENABLED = enabled;
    const module = await Test.createTestingModule({
      controllers: [
        EmployeesController,
        AuthController,
        AttendanceController,
        MonitoringController,
        HistoryController,
        RecordsController,
      ],
      providers: [
        { provide: InternalClient, useValue: {} },
        { provide: GATEWAY_CONFIG, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    return app.getHttpServer() as import('node:http').Server;
  }
  it('serves unprefixed docs with schemas, examples, cookie security and scoped CSP', async () => {
    const server = await start();
    const html = await request(server).get('/docs').expect(200);
    expect(html.type).toBe('text/html');
    expect(html.text).toContain('swagger-ui-init.js');
    expect(html.headers['content-security-policy']).not.toContain(
      'upgrade-insecure-requests',
    );
    const json = await request(server).get('/docs-json').expect(200);
    const document = json.body as OpenAPIObject;
    expect(document.info).toMatchObject({
      title: 'Dexa Presence API',
      version: '1',
    });
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/departments',
        '/api/v1/employees',
        '/api/v1/employees/{id}',
        '/api/v1/employees/{id}/activate',
        '/api/v1/employees/{id}/reset-password',
        '/api/v1/auth/login',
        '/api/v1/auth/me',
        '/api/v1/auth/password',
        '/api/v1/auth/logout',
        '/api/v1/attendances/me/today',
        '/api/v1/attendances/me',
        '/api/v1/attendances/check-in',
        '/api/v1/monitoring/today',
        '/api/v1/attendances/{attendanceId}/evidences/{type}',
      ]),
    );
    for (const [path, methods] of [
      ['/api/v1/departments', ['get']],
      ['/api/v1/employees', ['get', 'post']],
      ['/api/v1/employees/{id}', ['get', 'patch', 'delete']],
      ['/api/v1/employees/{id}/activate', ['post']],
      ['/api/v1/employees/{id}/reset-password', ['post']],
    ] as const) {
      for (const method of methods)
        expect(document.paths[path]).toHaveProperty(method);
    }
    const checkIn = document.paths['/api/v1/attendances/check-in']!.post!;
    expect(checkIn.requestBody).toHaveProperty(
      'content.multipart/form-data.schema.properties.photo.format',
      'binary',
    );
    expect(checkIn.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Idempotency-Key', required: true }),
      ]),
    );
    for (const status of ['201', '400', '409', '413', '415'])
      expect(checkIn.responses).toHaveProperty(status);
    const monitoring = document.paths['/api/v1/monitoring/today']!.get!;
    expect(monitoring.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'page', in: 'query', required: false }),
        expect.objectContaining({
          name: 'limit',
          in: 'query',
          required: false,
        }),
      ]),
    );
    const evidence =
      document.paths['/api/v1/attendances/{attendanceId}/evidences/{type}']!
        .get!;
    expect(evidence.responses['200']).toHaveProperty(
      'content.image/jpeg.schema.format',
      'binary',
    );
    for (const route of [monitoring, evidence])
      for (const status of ['400', '401', '403', '503', '504'])
        expect(route.responses[status]).toHaveProperty(
          'content.application/problem+json.schema.$ref',
          '#/components/schemas/ProblemDto',
        );
    expect(evidence.responses['404']).toBeDefined();
    expect(document.components?.securitySchemes?.dp_session).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: 'dp_session',
    });
    expect(document.components?.schemas).toHaveProperty('ProblemDto');
    expect(document.components?.schemas?.AuthResponseDto).toMatchObject({
      required: expect.arrayContaining(['joinDate']) as string[],
      properties: { joinDate: { type: 'string', format: 'date' } },
    });
    for (const action of ['check-in', 'check-out']) {
      const operation = document.paths[`/api/v1/attendances/${action}`]!.post!;
      expect(operation.responses['400']).toMatchObject({
        description: expect.stringContaining('LOCATION_REQUIRED') as string,
      });
      expect(operation.responses['409']).toMatchObject({
        description: expect.stringContaining('NOT_YET_JOINED') as string,
      });
      expect(operation.requestBody).toMatchObject({
        content: {
          'multipart/form-data': {
            schema: {
              required: ['photo', 'location'],
              properties: { location: { type: 'string', maxLength: 1024 } },
            },
          },
        },
      });
    }
    expect(
      document.paths['/api/v1/attendances/{id}']!.get!.responses['200'],
    ).toHaveProperty(
      'content.application/json.schema.$ref',
      '#/components/schemas/AttendanceDetailDto',
    );
    expect(document.components?.schemas?.AttendanceDetailDto).toMatchObject({
      properties: {
        checkInLocation: { nullable: true },
        checkOutLocation: { nullable: true },
      },
    });
    for (const dto of ['AttendanceRecordDto', 'AttendanceDetailDto'])
      expect(document.components?.schemas?.[dto]).toMatchObject({
        required: expect.arrayContaining([
          'evidence',
          'expiredEvidence',
        ]) as string[],
        properties: {
          expiredEvidence: {
            type: 'array',
            items: { type: 'string', enum: ['CHECK_IN', 'CHECK_OUT'] },
          },
        },
      });
    for (const path of ['/api/v1/attendances/me', '/api/v1/monitoring/today'])
      expect(document.paths[path]!.get!.responses['200']).toHaveProperty(
        'content.application/json.schema.properties.data.items.properties.expiredEvidence',
        {
          type: 'array',
          items: { type: 'string', enum: ['CHECK_IN', 'CHECK_OUT'] },
        },
      );
    expect(
      document.paths['/api/v1/attendances']!.get!.responses['200'],
    ).toHaveProperty(
      'content.application/json.schema.properties.data.items.$ref',
      '#/components/schemas/AttendanceRecordDto',
    );
    expect(document.components?.schemas?.AttendanceLocationDto).toMatchObject({
      required: [
        'latitude',
        'longitude',
        'accuracyM',
        'altitudeM',
        'deviceCapturedAt',
      ],
    });
    const login = document.paths['/api/v1/auth/login']!.post!;
    for (const status of ['400', '401', '403', '429', '503', '504'])
      expect(login.responses[status]).toHaveProperty(
        'content.application/problem+json.schema.$ref',
        '#/components/schemas/ProblemDto',
      );
    expect(document.paths['/api/v1/auth/password']!.patch!.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'X-CSRF-Token',
          in: 'header',
          required: true,
        }),
      ]),
    );
    const api = await request(server)
      .post('/api/v1/auth/login')
      .send({})
      .expect(400);
    expect(api.headers['content-security-policy']).toContain(
      'upgrade-insecure-requests',
    );
    await request(server).get('/api/v1/docs').expect(404);
  });
  it('removes UI, assets and JSON when DOCS_ENABLED=false', async () => {
    const server = await start('false');
    for (const path of ['/docs', '/docs-json', '/docs/swagger-ui-init.js'])
      await request(server).get(path).expect(404);
  });
});
