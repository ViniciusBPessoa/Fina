import { Module } from '@nestjs/common';
import { UploadsService } from '../../common/uploads.service';
import { AttachmentsController } from './attachments.controller';
import { ImportsController } from './imports.controller';
import { RulesController } from './rules.controller';

/** Importação de extrato e regras de categorização (UC-106 a UC-116, UC-044). */
@Module({
  controllers: [ImportsController, RulesController, AttachmentsController],
  providers: [UploadsService],
  exports: [UploadsService],
})
export class ImportsModule {}
