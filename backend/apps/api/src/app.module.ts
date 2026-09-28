import { Global, Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppSettingsService } from './common/app-settings.service';
import { JwtAuthGuard, WorkspaceMemberGuard } from './common/auth.guard';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { IdempotencyInterceptor } from './common/idempotency.interceptor';
import { PrismaService } from './common/prisma.service';
import { RequestIdMiddleware } from './common/request-context';
import { TokensService } from './common/tokens.service';
import { NatsService } from './events/nats.service';
import { OutboxRelayService } from './events/outbox-relay.service';
import { HealthModule } from './modules/health/health.module';
import { SystemModule } from './modules/system/system.module';
import { IdentityModule } from './modules/auth/auth.module';
import { FinanceModule } from './modules/finance/finance.module';
import { ImportsModule } from './modules/imports/imports.module';
import { AdminModule } from './modules/admin/admin.module';
import { NotificationsModule } from './modules/notifications/notifications.module';

/**
 * Infraestrutura compartilhada por todos os módulos de negócio.
 *
 * `@Global` porque cada módulo novo precisa do Prisma para montar o `Ctx`, e
 * importar este módulo em todos seria ruído.
 */
@Global()
@Module({
  providers: [
    PrismaService,
    NatsService,
    OutboxRelayService,
    TokensService,
    AppSettingsService,
    WorkspaceMemberGuard,
  ],
  exports: [
    PrismaService,
    NatsService,
    OutboxRelayService,
    TokensService,
    AppSettingsService,
    WorkspaceMemberGuard,
  ],
})
export class InfraModule {}

@Module({
  imports: [
    ScheduleModule.forRoot(),
    // Limite geral por usuário autenticado (§13). O login e o forgot-password
    // têm limites bem mais apertados, declarados com @Throttle no controller.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 600 }]),
    InfraModule,
    HealthModule,
    SystemModule,
    IdentityModule,
    FinanceModule,
    ImportsModule,
    AdminModule,
    NotificationsModule,
  ],
  providers: [
    // A ORDEM AQUI É O PIPELINE DA §10.1. No Nest:
    //   middleware → guards → interceptors → pipes → handler
    //
    // O requestId é MIDDLEWARE (configurado abaixo) porque precisa existir
    // antes dos guards: sem isso, 401, 403 e 404 sairiam sem id de correlação.
    // A idempotência é interceptor porque depende do usuário que o Jwt resolve.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: WorkspaceMemberGuard },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
