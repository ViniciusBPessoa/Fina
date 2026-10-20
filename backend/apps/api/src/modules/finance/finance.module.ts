import { Module } from '@nestjs/common';
import { AccountsController } from './accounts.controller';
import { CategoriesController, TagsController } from './categories.controller';
import { BudgetsController } from './budgets.controller';
import {
  CreditCardsController,
  InstallmentsController,
  InvoicesController,
} from './credit-cards.controller';
import { ForecastController } from './forecast.controller';
import { ReportsController } from './reports.controller';
import { GoalsController } from './goals.controller';
import { PlannedItemsController } from './planned-items.controller';
import { PlannedOccurrencesController } from './planned-occurrences.controller';
import { SuggestionsController } from './suggestions.controller';
import { TransactionsController } from './transactions.controller';

/**
 * O núcleo financeiro, o planejamento e a previsão (UC-030 a UC-059,
 * UC-074 a UC-095, UC-100 a UC-105).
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
    ForecastController,
    GoalsController,
    BudgetsController,
    ReportsController,
    CreditCardsController,
    InvoicesController,
    InstallmentsController,
    SuggestionsController,
  ],
})
export class FinanceModule {}
