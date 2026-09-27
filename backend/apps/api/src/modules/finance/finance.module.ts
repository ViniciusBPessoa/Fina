import { Module } from '@nestjs/common';
import { AccountsController } from './accounts.controller';
import { CategoriesController, TagsController } from './categories.controller';
import { PlannedItemsController } from './planned-items.controller';
import { PlannedOccurrencesController } from './planned-occurrences.controller';
import { TransactionsController } from './transactions.controller';

/**
 * O núcleo financeiro e o planejamento (UC-030 a UC-059, UC-074 a UC-088).
 *
 * Tudo aqui vive sob `/workspaces/:wsId/` — é isso que dá ao
 * `WorkspaceMemberGuard` o que checar antes de qualquer leitura de dinheiro
 * (§10). Uma rota financeira sem `:wsId` seria uma rota sem isolamento.
 */
@Module({
  controllers: [
    AccountsController,
    CategoriesController,
    TagsController,
    TransactionsController,
    PlannedItemsController,
    PlannedOccurrencesController,
  ],
})
export class FinanceModule {}
