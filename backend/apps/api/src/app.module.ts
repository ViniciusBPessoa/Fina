import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaService } from './common/prisma.service';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { RequestIdInterceptor } from './common/request-context';
import { NatsService } from './events/nats.service';
import { OutboxRelayService } from './events/outbox-relay.service';
import { HealthModule } from './modules/health/health.module';
import { SystemModule } from './modules/system/system.module';

/**
 * Infraestrutura compartilhada por todos os módulos de negócio: o handle do
 * banco, a conexão com o NATS e o relay da outbox.
 *
 * `@Global` porque cada módulo novo (auth, contas, transações…) vai precisar
 * do Prisma para montar o `Ctx`, e importar este módulo em todos seria ruído.
 */
@Global()
@Module({
  providers: [PrismaService, NatsService, OutboxRelayService],
  exports: [PrismaService, NatsService, OutboxRelayService],
})
export class InfraModule {}

@Module({
  imports: [ScheduleModule.forRoot(), InfraModule, HealthModule, SystemModule],
  providers: [
    // A ordem importa: o requestId precisa existir antes de qualquer erro ser
    // formatado, porque ele entra no corpo da resposta de erro (§10).
    { provide: APP_INTERCEPTOR, useClass: RequestIdInterceptor },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
