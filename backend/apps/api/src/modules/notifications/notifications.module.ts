import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { StreamController } from './stream.controller';

/**
 * O sino e o fluxo de eventos (UC-123 a UC-127).
 *
 * Fora do `FinanceModule` porque nada aqui é do workspace: o sino é do
 * usuário, e o SSE assina TODOS os espaços dele numa conexão só.
 */
@Module({
  controllers: [NotificationsController, StreamController],
})
export class NotificationsModule {}
