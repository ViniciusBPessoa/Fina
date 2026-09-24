import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadEnv } from './config/env';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  process.env.TZ = env.TZ;

  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();

  await app.listen(env.WORKER_PORT, '0.0.0.0');

  const logger = new Logger('bootstrap');
  logger.log(`worker :${env.WORKER_PORT} · consumers e crons ativos · TZ=${env.TZ}`);
}

void bootstrap();
