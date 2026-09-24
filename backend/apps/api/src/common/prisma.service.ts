/**
 * O handle do banco, injetável.
 *
 * Repare que a API pega o cliente de `@fina/core`, não de `@fina/db` — o lint
 * proíbe o segundo (§4.3). A API carrega o handle para dentro do `Ctx` e o
 * entrega aos casos de uso; ela própria nunca escreve uma query.
 */

import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { createPrisma, disconnectPrisma, pingDatabase, type PrismaClient } from '@fina/core';

@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: PrismaClient = createPrisma();

  ping(): Promise<boolean> {
    return pingDatabase(this.client);
  }

  async onModuleDestroy(): Promise<void> {
    await disconnectPrisma();
  }
}
