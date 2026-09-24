import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { createPinoLogger, PinoLoggerService } from './common/logger';
import { SERVICE_NAME, loadEnv } from './config/env';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  process.env.TZ = env.TZ;

  const logger = createPinoLogger(SERVICE_NAME, env.LOG_LEVEL, env.NODE_ENV !== 'production');
  const app = await NestFactory.create(AppModule, { logger: new PinoLoggerService(logger) });
  app.enableShutdownHooks();

  await app.listen(env.WORKER_PORT, '0.0.0.0');

  new Logger('bootstrap').log(
    `worker :${env.WORKER_PORT} · consumers e crons ativos · TZ=${env.TZ}`,
  );
}

void bootstrap();
