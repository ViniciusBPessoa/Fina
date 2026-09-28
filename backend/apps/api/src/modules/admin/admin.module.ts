import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';

/** Administração do sistema (UC-128 a UC-133). Sem nenhum caso de uso financeiro. */
@Module({ controllers: [AdminController] })
export class AdminModule {}
