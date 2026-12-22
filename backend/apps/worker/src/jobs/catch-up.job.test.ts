import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { CatchUpJob } from './catch-up.job';
import type { InvoicesJob } from './invoices.job';
import type { PlannedAutoConfirmJob } from './planned-auto-confirm.job';

function montar(confirmar: () => Promise<void>) {
  const ordem: string[] = [];
  const planned = {
    run: vi.fn(async () => {
      ordem.push('confirmar');
      await confirmar();
    }),
  };
  const invoices = {
    closeDue: vi.fn(async () => {
      ordem.push('fechar');
    }),
    warnDueSoon: vi.fn(),
  };
  const job = new CatchUpJob(
    planned as unknown as PlannedAutoConfirmJob,
    invoices as unknown as InvoicesJob,
  );
  return { job, ordem, invoices };
}

describe('CatchUpJob — o computador estava desligado de madrugada', () => {
  it('confirma os previstos e depois fecha as faturas, sem disparar avisos', async () => {
    const { job, ordem, invoices } = montar(async () => {});
    await job.run();
    expect(ordem).toEqual(['confirmar', 'fechar']);
    expect(invoices.warnDueSoon).not.toHaveBeenCalled();
  });

  it('a falha de um não impede o outro nem derruba o worker', async () => {
    const { job, ordem } = montar(async () => {
      throw new Error('banco fora do ar');
    });
    await expect(job.run()).resolves.toBeUndefined();
    expect(ordem).toEqual(['confirmar', 'fechar']);
  });
});
