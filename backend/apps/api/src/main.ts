import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { APP_VERSION, loadEnv } from './config/env';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  process.env.TZ = env.TZ;

  const app = await NestFactory.create(AppModule);

  // Todas as rotas sob /api/v1. O Next reescreve /api/* para cá, então o
  // browser vê http://localhost:3000/api/v1/... numa origem só (§11).
  app.setGlobalPrefix('api/v1');

  app.use(helmet());
  app.use(cookieParser());

  // Sem CORS de propósito: browser e API compartilham origem via proxy (§13).
  // Se um dia isso mudar, é aqui que a decisão fica explícita.

  const swagger = new DocumentBuilder()
    .setTitle('Fina — API')
    .setDescription('Controle e planejamento financeiro. Contratos em @fina/contracts.')
    .setVersion(APP_VERSION)
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, swagger));

  app.enableShutdownHooks();

  await app.listen(env.API_PORT, '0.0.0.0');

  const logger = new Logger('bootstrap');
  logger.log(`api :${env.API_PORT} · rotas em /api/v1 · docs em /api/docs · TZ=${env.TZ}`);
}

void bootstrap();
