import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { config } from 'dotenv';
import { SwaggerModule } from '@nestjs/swagger';
import { load } from 'js-yaml';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ApiExceptionFilter } from './platform/api-exception.filter';
import { fieldErrorsFromValidation } from './platform/validation-errors';

config({ path: resolve(__dirname, '../../../.env') });

async function bootstrap() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  if (!process.env.JWT_ACCESS_SECRET || process.env.JWT_ACCESS_SECRET.length < 32 || process.env.JWT_ACCESS_SECRET.startsWith('replace-with')) {
    throw new Error('JWT_ACCESS_SECRET must contain at least 32 characters');
  }
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Bulk imports (salaries, branches) send up to a few thousand rows; keep a firm ceiling well above that.
  app.useBodyParser('json', { limit: '5mb' });
  app.setGlobalPrefix('api');
  app.enableCors({ origin: (process.env.CORS_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean), credentials: true });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
    exceptionFactory: errors => new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Request validation failed', fieldErrors: fieldErrorsFromValidation(errors) }),
  }));
  app.useGlobalFilters(new ApiExceptionFilter());
  app.use((request: { headers: Record<string, string | string[] | undefined>; requestId?: string }, response: { setHeader(name: string, value: string): void }, next: () => void) => {
    const incomingId = request.headers['x-request-id'];
    request.requestId = typeof incomingId === 'string' && incomingId.length <= 128 ? incomingId : randomUUID();
    response.setHeader('x-request-id', request.requestId);
    next();
  });
  const contractPath = resolve(__dirname, '../../../packages/contracts/openapi.yaml');
  const contract = load(await readFile(contractPath, 'utf8')) as Record<string, unknown>;
  SwaggerModule.setup('docs', app, contract as never);
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
