/**
 * @fina/domain — a camada de domínio (§4.2).
 *
 * Funções PURAS: recebem tudo por parâmetro, não abrem conexão, não conhecem
 * Prisma, NATS nem Nest. O ESLint quebra o build se alguém tentar (§4.3).
 *
 * O critério para um código morar aqui, e não em `core`: se a função precisa
 * saber o que está no banco, é `core`; se consegue receber tudo por parâmetro,
 * é `domain`. Na dúvida, escreva aqui e deixe o `core` buscar os dados.
 *
 * O que chega em cada etapa (§9.6):
 *
 *   etapa 3  computeBalance · regras de forma · normalizeDescription
 *   etapa 4  expandOccurrences · estimateVariable
 *   etapa 5  computeForecast · savingsPlan · projectGoal
 *   etapa 8  resolveInvoice · splitInstallments · computeInvoice
 *   etapa 9  importHash · matchPlannedOccurrence
 *   etapa 11 detectRecurring · suggestRules · computeVariations · simulate
 */

export * from './errors';
export * from './assert';

// etapa 3: saldo e regras de lançamento
export * from './balance';
export * from './transaction-rules';

// etapa 4: ocorrências previstas
export * from './planned';

// etapa 5: previsão, poupança e metas
export * from './forecast';
export * from './goals';

// etapa 7: orçamentos e relatórios
export * from './budgets';

// etapa 8: cartão de crédito
export * from './invoices';

// etapa 9: importação de extrato
export * from './imports';

// etapa 11: sugestões, comparação com o passado e simulação
export * from './recurring';
export * from './variation';
export * from './simulation';
export * from './free-until-month-end';
