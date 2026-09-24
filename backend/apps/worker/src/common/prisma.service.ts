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
