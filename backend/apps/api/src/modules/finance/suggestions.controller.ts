/**
 * UC-140 (§10): as sugestões que o histórico produz.
 *
 * Uma rota de leitura e duas de decisão. O que NÃO existe aqui é uma rota de
 * "aceitar": aprovar uma recorrência é um `POST /planned-items` com o
 * formulário preenchido, e aprovar uma regra é um `POST /rules` — os mesmos
 * endpoints de sempre, com a mesma validação e a mesma auditoria. O motivo
 * está no topo de `suggestions.ts` em @fina/contracts.
 *
 * `GET` é de leitura e serve a qualquer membro. Recusar é escrita e exige
 * `EDITOR`: a recusa muda o que o espaço inteiro vê, e um `VIEWER` não decide
 * o que os outros deixam de enxergar.
 */

import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  dismissSuggestionSchema,
  suggestionsQuerySchema,
  type DismissSuggestionInput,
  type SuggestionsQuery,
  type SuggestionsResponse,
} from '@fina/contracts';
import { dismissSuggestion, listSuggestions, restoreSuggestion, type Ctx } from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('suggestions')
@Controller('workspaces/:wsId/suggestions')
export class SuggestionsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({
    summary: 'Recorrências sem previsto, regras que o histórico sugere e previstos parados',
  })
  async list(
    @Param('wsId') wsId: string,
    @Query(zodBody(suggestionsQuerySchema)) query: SuggestionsQuery,
  ): Promise<SuggestionsResponse> {
    return listSuggestions(this.prisma.client, wsId, query);
  }

  /**
   * `204` e não o objeto: não há recurso novo para devolver, e a tela já sabe
   * o que removeu da lista.
   */
  @Post('dismiss')
  @RequireRole('EDITOR')
  @HttpCode(204)
  @ApiOperation({ summary: 'Recusa uma sugestão, para ela não voltar' })
  async dismiss(
    @Body(zodBody(dismissSuggestionSchema)) body: DismissSuggestionInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await dismissSuggestion({ ...ctx, prisma: this.prisma.client }, body);
  }

  @Post('restore')
  @RequireRole('EDITOR')
  @HttpCode(204)
  @ApiOperation({ summary: 'Desfaz a recusa de uma sugestão' })
  async restore(
    @Body(zodBody(dismissSuggestionSchema)) body: DismissSuggestionInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await restoreSuggestion({ ...ctx, prisma: this.prisma.client }, body);
  }
}
