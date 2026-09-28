/**
 * UC-060 a UC-073: cartões, faturas e parcelamento.
 *
 * Tudo aqui vive sob `/workspaces/:wsId/`, inclusive as faturas — que a §10
 * lista como rota de nível superior. O motivo é o `WorkspaceMemberGuard`: ele
 * só sabe checar o `:wsId` da rota, e um `GET /invoices/:id` solto passaria
 * sem NENHUMA verificação de vínculo. Conhecer o id de uma fatura bastaria
 * para ler a dívida de outra pessoa. Um mecanismo de isolamento, não dois.
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createInstallmentsSchema,
  invoicesQuerySchema,
  payInvoiceSchema,
  updateInstallmentsSchema,
  type CreateInstallmentsInput,
  type CreditCard,
  type CreditCardListResponse,
  type InstallmentGroupDto,
  type InstallmentsChangeResult,
  type InstallmentsResult,
  type InvoiceDetail,
  type InvoiceListResponse,
  type InvoicesQuery,
  type PayInvoiceInput,
  type PayInvoiceResult,
  type UpdateInstallmentsInput,
} from '@fina/contracts';
import {
  createInstallments,
  deleteInstallments,
  getCreditCard,
  getInstallmentGroup,
  getInvoice,
  listCreditCards,
  listInvoices,
  payInvoice,
  removeInvoicePayment,
  updateInstallments,
  type Ctx,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('credit-cards')
@Controller('workspaces/:wsId/credit-cards')
export class CreditCardsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Cartões do espaço, com limite disponível' })
  async list(@Param('wsId') wsId: string): Promise<CreditCardListResponse> {
    return listCreditCards(this.prisma.client, wsId);
  }

  /** UC-072. */
  @Get(':accountId')
  async one(
    @Param('wsId') wsId: string,
    @Param('accountId') accountId: string,
  ): Promise<CreditCard> {
    return getCreditCard(this.prisma.client, wsId, accountId);
  }

  /** UC-065. */
  @Get(':accountId/invoices')
  async invoices(
    @Param('wsId') wsId: string,
    @Param('accountId') accountId: string,
    @Query(zodBody(invoicesQuerySchema)) query: InvoicesQuery,
  ): Promise<InvoiceListResponse> {
    return listInvoices(this.prisma.client, wsId, accountId, query.limit);
  }
}

@ApiTags('credit-cards')
@Controller('workspaces/:wsId/invoices')
export class InvoicesController {
  constructor(private readonly prisma: PrismaService) {}

  /** UC-066. */
  @Get(':id')
  @ApiOperation({ summary: 'A fatura com lançamentos, pagamentos e derivados' })
  async one(@Param('wsId') wsId: string, @Param('id') id: string): Promise<InvoiceDetail> {
    return getInvoice(this.prisma.client, wsId, id);
  }

  /** UC-068 e UC-069: o mesmo endpoint. Pagar parte é pagar com outro valor. */
  @Post(':id/pay')
  @RequireRole('EDITOR')
  @HttpCode(201)
  async pay(
    @Param('id') id: string,
    @Body(zodBody(payInvoiceSchema)) body: PayInvoiceInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<PayInvoiceResult> {
    return payInvoice({ ...ctx, prisma: this.prisma.client }, id, body);
  }

  /** UC-070. Nada é recalculado: os derivados voltam sozinhos na leitura. */
  @Delete(':id/payments/:txId')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async removePayment(
    @Param('id') id: string,
    @Param('txId') txId: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await removeInvoicePayment({ ...ctx, prisma: this.prisma.client }, id, txId);
  }
}

@ApiTags('credit-cards')
@Controller('workspaces/:wsId/installments')
export class InstallmentsController {
  constructor(private readonly prisma: PrismaService) {}

  /** UC-061. O valor do corpo é o TOTAL da compra, não o da parcela. */
  @Post()
  @RequireRole('EDITOR')
  @HttpCode(201)
  @ApiOperation({ summary: 'Parcela uma compra em N vezes no cartão' })
  async create(
    @Body(zodBody(createInstallmentsSchema)) body: CreateInstallmentsInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<InstallmentsResult> {
    return createInstallments({ ...ctx, prisma: this.prisma.client }, body);
  }

  @Get(':groupId')
  async one(
    @Param('wsId') wsId: string,
    @Param('groupId') groupId: string,
  ): Promise<InstallmentGroupDto> {
    return getInstallmentGroup(this.prisma.client, wsId, groupId);
  }

  /** UC-062. `?from=N` altera da parcela N em diante. */
  @Patch(':groupId')
  @RequireRole('EDITOR')
  async update(
    @Param('groupId') groupId: string,
    @Query(zodBody(updateInstallmentsSchema)) query: UpdateInstallmentsInput,
    @Body(zodBody(updateInstallmentsSchema)) body: UpdateInstallmentsInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<InstallmentsChangeResult> {
    // `from` vem da query (é um recorte, não um dado) e o resto do corpo. Juntar
    // aqui é o que deixa a rota ser `PATCH .../:groupId?from=3` como a §7 pede.
    return updateInstallments({ ...ctx, prisma: this.prisma.client }, groupId, {
      ...body,
      from: query.from,
    });
  }

  /** UC-063. As parcelas em fatura fechada permanecem. */
  @Delete(':groupId')
  @RequireRole('EDITOR')
  async remove(
    @Param('groupId') groupId: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<InstallmentsChangeResult> {
    return deleteInstallments({ ...ctx, prisma: this.prisma.client }, groupId);
  }
}
