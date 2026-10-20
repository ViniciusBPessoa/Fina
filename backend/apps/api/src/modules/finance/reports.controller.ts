/**
 * UC-117 a UC-122 (§10): painel e relatórios.
 *
 * Todo endpoint recebe o usuário além do workspace, porque o recorte do mês é
 * dele: duas pessoas no mesmo espaço com `monthStartDay` diferente veem meses
 * diferentes, e isso é correto.
 */

import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  byCategoryQuerySchema,
  exportQuerySchema,
  reportPeriodQuerySchema,
  reportRangeQuerySchema,
  variationQuerySchema,
  type ByCategoryQuery,
  type ByCategoryResponse,
  type ByNatureResponse,
  type CashflowResponse,
  type ExportQuery,
  type MonthCloseResponse,
  type NetWorthResponse,
  type ReportPeriodQuery,
  type ReportRangeQuery,
  type SavingsRateResponse,
  type SummaryResponse,
  type VariationQuery,
  type VariationResponse,
} from '@fina/contracts';
import {
  exportCsv,
  reportByCategory,
  reportByNature,
  reportCashflow,
  reportMonthClose,
  reportNetWorth,
  reportSavingsRate,
  reportSummary,
  reportVariation,
} from '@fina/core';
import type { RequestUser } from '../../common/auth.guard';
import { CurrentUser } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('reports')
@Controller('workspaces/:wsId/reports')
export class ReportsController {
  constructor(private readonly prisma: PrismaService) {}

  /** UC-117: o painel inteiro numa chamada. */
  @Get('summary')
  @ApiOperation({ summary: 'Tudo que o painel mostra, no recorte do mês do usuário' })
  async summary(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @Query(zodBody(reportPeriodQuerySchema)) query: ReportPeriodQuery,
  ): Promise<SummaryResponse> {
    return reportSummary(this.prisma.client, wsId, user.id, query.month);
  }

  /** UC-118. */
  @Get('by-category')
  async byCategory(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @Query(zodBody(byCategoryQuerySchema)) query: ByCategoryQuery,
  ): Promise<ByCategoryResponse> {
    return reportByCategory(this.prisma.client, wsId, user.id, query);
  }

  /**
   * UC-138: o que mudou em relação ao passado.
   *
   * Separado de `by-category` embora leia os mesmos dados, porque a pergunta
   * é outra e a ordenação é outra — aqui as categorias vêm pela MUDANÇA, e
   * é isso que faz o aluguel sair da lista e o mercado aparecer.
   */
  @Get('variation')
  @ApiOperation({ summary: 'As categorias ordenadas pelo quanto mudaram, e o que explica' })
  async variation(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @Query(zodBody(variationQuerySchema)) query: VariationQuery,
  ): Promise<VariationResponse> {
    return reportVariation(this.prisma.client, wsId, user.id, query);
  }

  /** UC-139: as pendências do mês e o veredito, numa chamada. */
  @Get('close')
  @ApiOperation({ summary: 'O fecho do mês: o que falta resolver e como o mês foi' })
  async close(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @Query(zodBody(reportPeriodQuerySchema)) query: ReportPeriodQuery,
  ): Promise<MonthCloseResponse> {
    return reportMonthClose(this.prisma.client, wsId, user.id, query.month);
  }

  /** UC-120. */
  @Get('by-nature')
  async byNature(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @Query(zodBody(reportPeriodQuerySchema)) query: ReportPeriodQuery,
  ): Promise<ByNatureResponse> {
    return reportByNature(this.prisma.client, wsId, user.id, query.month);
  }

  /** UC-119. */
  @Get('net-worth')
  async netWorth(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @Query(zodBody(reportRangeQuerySchema)) query: ReportRangeQuery,
  ): Promise<NetWorthResponse> {
    return reportNetWorth(this.prisma.client, wsId, user.id, query.months);
  }

  /** UC-121. */
  @Get('savings-rate')
  async savingsRateReport(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @Query(zodBody(reportRangeQuerySchema)) query: ReportRangeQuery,
  ): Promise<SavingsRateResponse> {
    return reportSavingsRate(this.prisma.client, wsId, user.id, query.months);
  }

  @Get('cashflow')
  async cashflow(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @Query(zodBody(reportRangeQuerySchema)) query: ReportRangeQuery,
  ): Promise<CashflowResponse> {
    return reportCashflow(this.prisma.client, wsId, user.id, query.months);
  }

  /**
   * UC-122.
   *
   * `@Res()` porque a resposta é um arquivo, não JSON: o `Content-Disposition`
   * é o que faz o browser baixar em vez de exibir, e o nome do arquivo precisa
   * chegar junto.
   */
  @Get('export.csv')
  @ApiOperation({ summary: 'Leva o relatório para a planilha, com os filtros da tela' })
  async exportReport(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @Query(zodBody(exportQuerySchema)) query: ExportQuery,
    @Res() res: Response,
  ): Promise<void> {
    const { filename, content } = await exportCsv(this.prisma.client, wsId, user.id, query);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  }
}
