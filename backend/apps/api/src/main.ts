import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { AppModule } from './app.module';
import { createPinoLogger, PinoLoggerService } from './common/logger';
import { REQUEST_ID_HEADER } from './common/request-context';
import { APP_VERSION, SERVICE_NAME, loadEnv } from './config/env';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  process.env.TZ = env.TZ;

  const logger = createPinoLogger(SERVICE_NAME, env.LOG_LEVEL, env.NODE_ENV !== 'production');
  const app = await NestFactory.create(AppModule, { logger: new PinoLoggerService(logger) });

  // Uma linha por request, sempre com o requestId que o interceptor gerou —
  // é o fio que liga esta chamada ao AuditLog e ao log do worker (§9.2).
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const existing = req.headers[REQUEST_ID_HEADER];
        const id = typeof existing === 'string' && existing ? existing : undefined;
        if (id) res.setHeader(REQUEST_ID_HEADER, id);
        return id ?? '';
      },
      customProps: (req) => ({ requestId: (req as { id?: string }).id }),
      autoLogging: { ignore: (req) => req.url === '/api/v1/health' },
    }),
  );

  // Todas as rotas sob /api/v1. O Next reescreve /api/* para cá, então o
  // browser vê http://localhost:3000/api/v1/... numa origem só (§11).
  app.setGlobalPrefix('api/v1');

  /**
   * Confia em exatamente UM salto de proxy: o Next, que reescreve `/api/*`
   * para cá e acrescenta o `X-Forwarded-For` e o `X-Forwarded-Proto`.
   *
   * Sem isto, `req.ip` de TODA requisição era o IP do Next, e o limite de
   * tentativas de login (10 por minuto) virava um limite da casa inteira —
   * alguém errando a senha no celular trancava o login de todo mundo. Com
   * isto ele volta a ser por pessoa, e `req.secure` passa a dizer se o
   * browser usou HTTPS (o cookie de sessão depende disso).
   *
   * Um salto, e não "qualquer endereço de rede local": com a segunda regra,
   * um aparelho da própria rede poderia mandar um `X-Forwarded-For` inventado
   * e escolher o IP com que é contado. Com `1`, vale o endereço que o Next
   * viu, que é o único que ele não escreve a pedido de ninguém.
   */
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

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

  new Logger('bootstrap').log(
    `api :${env.API_PORT} · rotas em /api/v1 · docs em /api/docs · TZ=${env.TZ}`,
  );
}

void bootstrap();
