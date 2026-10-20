/**
 * UC-089 a UC-093 (§10): previsão e plano de poupança.
 *
 * `comparison` existe além de `forecast` porque a tela desenha os três
 * cenários no mesmo gráfico. Pedir três vezes a mesma janela faria três
 * expansões idênticas de ocorrências no servidor para variar um parâmetro que
 * é puro.
 */

import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  forecastQuerySchema,
  savingsStatusQuerySchema,
  simulationInputSchema,
  upsertSavingsPlanSchema,
  type ForecastComparison,
  type ForecastQuery,
  type ForecastResponse,
  type SavingsPlan,
  type SavingsPlanStatus,
  type SavingsStatusQuery,
  type SimulationInput,
  type SimulationResponse,
  type UpsertSavingsPlanInput,
} from '@fina/contracts';
import {
  computeWorkspaceForecast,
  forecastComparison,
  getSavingsPlan,
  savingsPlanStatus,
  simulateWorkspaceForecast,
  upsertSavingsPlan,
  type Ctx,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('forecast')
@Controller('workspaces/:wsId')
export class ForecastController {
  constructor(private readonly prisma: PrismaService) {}

  /** UC-089, UC-090, UC-091. */
  @Get('forecast')
  @ApiOperation({ summary: 'A previsão mês a mês, num cenário' })
  async forecast(
    @Param('wsId') wsId: string,
    @Query(zodBody(forecastQuerySchema)) query: ForecastQuery,
  ): Promise<ForecastResponse> {
    return computeWorkspaceForecast(this.prisma.client, wsId, query);
  }

  /** UC-090: os três cenários juntos, para o gráfico. */
  @Get('forecast/comparison')
  @ApiOperation({ summary: 'Conservador, esperado e otimista na mesma janela' })
  async comparison(
    @Param('wsId') wsId: string,
    @Query(zodBody(forecastQuerySchema)) query: ForecastQuery,
  ): Promise<ForecastComparison> {
    return forecastComparison(this.prisma.client, wsId, query);
  }

  @Get('savings-plan')
  async plan(@Param('wsId') wsId: string): Promise<SavingsPlan | null> {
    return getSavingsPlan(this.prisma.client, wsId);
  }

  /** UC-092. `PUT` porque é um por espaço. */
  @Put('savings-plan')
  @RequireRole('EDITOR')
  async upsert(
    @Body(zodBody(upsertSavingsPlanSchema)) body: UpsertSavingsPlanInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<SavingsPlan> {
    return upsertSavingsPlan({ ...ctx, prisma: this.prisma.client }, body);
  }

  /**
   * UC-137: a previsão com e sem a hipótese.
   *
   * `POST` numa operação que NÃO ESCREVE NADA, e isso é deliberado. O que
   * justifica o verbo aqui é o corpo: a hipótese tem itens, parcelamentos e
   * uma lista aninhada, e isso não cabe em query string sem virar uma
   * codificação caseira. A alternativa — gravar a hipótese como um previsto
   * "de teste" e consultar por GET — é muito pior: um previsto de teste
   * esquecido no banco passa a contar na previsão de verdade, nos alertas e
   * no plano de poupança.
   *
   * Pelo mesmo motivo não pede `Idempotency-Key`: não há o que duplicar. E
   * exige apenas leitura de membro, porque simular não muda o espaço.
   */
  @Post('forecast/simulate')
  @ApiOperation({ summary: 'Simula uma decisão contra a previsão, sem gravar nada' })
  async simulate(
    @Param('wsId') wsId: string,
    @Body(zodBody(simulationInputSchema)) body: SimulationInput,
  ): Promise<SimulationResponse> {
    return simulateWorkspaceForecast(this.prisma.client, wsId, body);
  }

  /** UC-093 e UC-105. */
  @Get('savings-plan/status')
  @ApiOperation({ summary: 'Se o plano fecha, e quais metas ficam descobertas' })
  async status(
    @Param('wsId') wsId: string,
    @Query(zodBody(savingsStatusQuerySchema)) query: SavingsStatusQuery,
  ): Promise<SavingsPlanStatus> {
    return savingsPlanStatus(this.prisma.client, wsId, query);
  }
}
