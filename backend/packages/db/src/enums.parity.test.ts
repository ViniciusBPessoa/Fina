import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as contracts from '@fina/contracts';

/**
 * O mesmo enum existe em dois lugares: shared/contracts (que o front e a API
 * usam) e schema.prisma (que o banco usa). Eles NÃO podem divergir — se
 * divergirem, o Prisma aceita um valor que o Zod rejeita, ou o contrário, e o
 * erro só aparece em produção.
 *
 * Este teste lê o schema como texto de propósito: não depende de `prisma
 * generate` ter rodado e enxerga a fonte, não o cliente gerado.
 */

const schema = readFileSync(join(__dirname, '..', 'prisma', 'schema.prisma'), 'utf8');

function prismaEnum(name: string): string[] {
  const match = schema.match(new RegExp(`enum\\s+${name}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`enum ${name} não existe no schema.prisma`);
  return match[1]!
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, '').trim())
    .filter((line) => line.length > 0 && !line.startsWith('///'));
}

/** Enums que existem dos dois lados com o mesmo nome e os mesmos valores. */
const SHARED: Array<[string, readonly string[]]> = [
  ['UserRole', contracts.UserRole.options],
  ['WorkspaceRole', contracts.WorkspaceRole.options],
  ['AccountType', contracts.AccountType.options],
  ['CategoryType', contracts.CategoryType.options],
  ['CategoryNature', contracts.CategoryNature.options],
  ['TransactionType', contracts.TransactionType.options],
  ['TransactionStatus', contracts.TransactionStatus.options],
  ['InvoiceStatus', contracts.InvoiceStatus.options],
  ['PlannedFrequency', contracts.PlannedFrequency.options],
  ['PlannedAmountMode', contracts.PlannedAmountMode.options],
  ['PlannedEstimateMode', contracts.PlannedEstimateMode.options],
  ['PlannedCertainty', contracts.PlannedCertainty.options],
  ['PlannedOverrideStatus', contracts.PlannedOverrideStatus.options],
  ['SavingsPlanMode', contracts.SavingsPlanMode.options],
  ['ImportSource', contracts.ImportSource.options],
  ['ImportStatus', contracts.ImportStatus.options],
  ['AuditAction', contracts.AuditAction.options],
  ['SuggestionKind', contracts.SuggestionKind.options],
];

describe('paridade de enums entre @fina/contracts e schema.prisma', () => {
  it.each(SHARED)('%s tem os mesmos valores dos dois lados', (name, values) => {
    expect(prismaEnum(name)).toEqual([...values]);
  });

  it('cobre todos os enums declarados no schema', () => {
    const noSchema = [...schema.matchAll(/enum\s+(\w+)\s*\{/g)].map((m) => m[1]!);
    const cobertos = SHARED.map(([name]) => name);
    expect(noSchema.sort()).toEqual(cobertos.sort());
  });
});

describe('invariantes do schema que o Prisma não declara', () => {
  it('nenhum campo de dinheiro usa Float ou Decimal (§8.1)', () => {
    const suspeitos = schema
      .split('\n')
      .filter((line) => /(Cents|amount|limit|target)\w*\s+(Float|Decimal)/i.test(line));
    expect(suspeitos).toEqual([]);
  });

  it('todo campo *Cents é Int', () => {
    const campos = [...schema.matchAll(/^\s*(\w*Cents)\s+(\w+)/gm)];
    expect(campos.length).toBeGreaterThan(0);
    for (const [, nome, tipo] of campos) {
      expect(tipo, `${nome} deveria ser Int`).toBe('Int');
    }
  });

  it('datas de negócio são @db.Date, não DateTime com hora', () => {
    // `date` em Transaction, `deadline` em Goal, `month` em Budget, etc.
    for (const campo of [
      'date',
      'deadline',
      'month',
      'startDate',
      'endDate',
      'closingDate',
      'dueDate',
      'referenceMonth',
      'occurrenceDate',
      'newDate',
      'startMonth',
      'initialBalanceDate',
      'plannedDate',
    ]) {
      const linhas = [...schema.matchAll(new RegExp(`^\\s*${campo}\\s+DateTime\\??.*$`, 'gm'))];
      for (const [linha] of linhas) {
        expect(linha, `${campo} precisa de @db.Date`).toContain('@db.Date');
      }
    }
  });
});
