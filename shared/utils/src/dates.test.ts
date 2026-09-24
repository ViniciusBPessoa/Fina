import { describe, expect, it } from 'vitest';
import {
  DateError,
  addDays,
  addMonths,
  assertISODate,
  clampDayToMonth,
  daysInMonth,
  dayOfWeek,
  financialMonthRange,
  firstDayOfMonth,
  lastDayOfMonth,
  monthKey,
} from './dates';

describe('clampDayToMonth — a regra do dia 31 (§9.6)', () => {
  it('dia 31 em fevereiro vira o último dia', () => {
    expect(clampDayToMonth(2026, 2, 31)).toBe(28);
    expect(clampDayToMonth(2028, 2, 31)).toBe(29); // bissexto
  });

  it('dia 31 em mês de 30 dias vira 30', () => {
    expect(clampDayToMonth(2026, 4, 31)).toBe(30);
    expect(clampDayToMonth(2026, 11, 31)).toBe(30);
  });

  it('não mexe em dia que existe', () => {
    expect(clampDayToMonth(2026, 3, 31)).toBe(31);
    expect(clampDayToMonth(2026, 3, 15)).toBe(15);
  });
});

describe('daysInMonth', () => {
  it('conhece fevereiro bissexto', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2000, 2)).toBe(29); // divisível por 400
    expect(daysInMonth(1900, 2)).toBe(28); // divisível por 100, não por 400
  });

  it('conhece os meses de 30 e 31', () => {
    expect(daysInMonth(2026, 1)).toBe(31);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });
});

describe('addMonths', () => {
  it('não pula mês quando o dia não existe (§9.6)', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-01-31', 3)).toBe('2026-04-30');
  });

  it('atravessa o fim do ano', () => {
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
  });

  it('anda 12 meses de uma vez', () => {
    expect(addMonths('2026-03-10', 12)).toBe('2027-03-10');
    expect(addMonths('2026-03-10', 24)).toBe('2028-03-10');
  });

  it('não sofre com fuso horário', () => {
    // O bug clássico: somar mês com Date local e voltar um dia
    expect(addMonths('2026-03-01', 1)).toBe('2026-04-01');
    expect(addMonths('2026-10-01', 1)).toBe('2026-11-01');
  });
});

describe('addDays', () => {
  it('atravessa o fim do mês e do ano', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
  });
});

describe('utilitários de mês', () => {
  it('extrai a chave do mês', () => {
    expect(monthKey('2026-07-15')).toBe('2026-07');
  });

  it('acha o primeiro e o último dia', () => {
    expect(firstDayOfMonth('2026-07-15')).toBe('2026-07-01');
    expect(lastDayOfMonth('2026-02-10')).toBe('2026-02-28');
    expect(lastDayOfMonth('2026-07-15')).toBe('2026-07-31');
  });

  it('calcula o dia da semana', () => {
    expect(dayOfWeek('2026-09-23')).toBe(3); // quarta-feira
  });
});

describe('financialMonthRange — mês financeiro do usuário (UC-011)', () => {
  it('com monthStartDay=1 é o mês do calendário', () => {
    expect(financialMonthRange('2026-07-15', 1)).toEqual({
      start: '2026-07-01',
      end: '2026-07-31',
    });
  });

  it('com monthStartDay=5, dia 10 cai no mês que começou dia 5', () => {
    expect(financialMonthRange('2026-07-10', 5)).toEqual({
      start: '2026-07-05',
      end: '2026-08-04',
    });
  });

  it('com monthStartDay=5, dia 3 ainda pertence ao mês anterior', () => {
    expect(financialMonthRange('2026-07-03', 5)).toEqual({
      start: '2026-06-05',
      end: '2026-07-04',
    });
  });

  it('lida com monthStartDay=31 em mês curto', () => {
    const range = financialMonthRange('2026-03-01', 31);
    expect(range.start).toBe('2026-02-28');
    expect(range.end).toBe('2026-03-30');
  });
});

describe('assertISODate', () => {
  it('recusa formato diferente de YYYY-MM-DD', () => {
    expect(() => assertISODate('15/07/2026')).toThrow(DateError);
    expect(() => assertISODate('2026-7-15')).toThrow(DateError);
    expect(() => assertISODate('')).toThrow(DateError);
    expect(() => assertISODate('2026-07-15')).not.toThrow();
  });
});
