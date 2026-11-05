'use client';

/**
 * UC-107 — enviar um extrato.
 *
 * ETAPA 12: três mudanças, as três para tirar trabalho da pessoa.
 *
 *  1. **Arrastar e soltar.** O arquivo pode ser solto em qualquer ponto da
 *     área, além do botão de escolher.
 *  2. **O banco é reconhecido pelo cabeçalho** (`detectBankFormat` em
 *     `@fina/parsers`). Nubank (conta e fatura) e Inter vêm com tudo
 *     preenchido — inclusive o sinal invertido do extrato de cartão, que a
 *     pessoa não teria como adivinhar e que transformava a fatura em receita.
 *     O resto ganha um palpite pelo nome das colunas, e a prévia mostra.
 *  3. **Cartão aceita importação.** Ele estava fora com o argumento de que
 *     criaria lançamentos sem fatura, mas a confirmação passa por
 *     `createTransaction`, que resolve a fatura pela data como no lançamento
 *     digitado. O CSV da fatura do Nubank é justamente o que mais se quer
 *     importar.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, FileText, Upload } from 'lucide-react';
import type { Account } from '@fina/contracts';
import {
  ParseError,
  detectBankFormat,
  previewCsv,
  type BankPreset,
  type CsvColumnMapping,
} from '@fina/parsers';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { useUploadImport } from './api';

interface Props {
  wsId: string;
  accounts: Account[];
}

interface CsvPreview {
  headers: string[];
  rows: string[][];
  headerRow: number;
}

type MappingKey = 'date' | 'amount' | 'description' | 'externalId' | 'credit' | 'debit';

export function UploadForm({ wsId, accounts }: Props) {
  const router = useRouter();
  const upload = useUploadImport(wsId);

  const [file, setFile] = useState<File | null>(null);
  const [accountId, setAccountId] = useState('');
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [preset, setPreset] = useState<BankPreset | null>(null);
  const [mapping, setMapping] = useState<CsvColumnMapping>({
    date: '',
    amount: '',
    description: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const source: 'OFX' | 'CSV' | null = file
    ? file.name.toLowerCase().endsWith('.ofx')
      ? 'OFX'
      : 'CSV'
    : null;

  const importable = accounts.filter((a) => !a.archivedAt);
  // O modelo reconhecido diz se o arquivo é de cartão ou de conta; a lista de
  // destino segue, e a escolha óbvia já vem marcada.
  const fitting = preset
    ? importable.filter((a) =>
        preset.accountKind === 'CARD' ? a.type === 'CREDIT_CARD' : a.type !== 'CREDIT_CARD',
      )
    : importable;

  async function onFile(chosen: File | null) {
    setError(null);
    setPreview(null);
    setPreset(null);
    setFile(chosen);
    if (!chosen) return;

    if (chosen.name.toLowerCase().endsWith('.ofx')) return;

    try {
      const text = await chosen.text();
      const result = previewCsv(text, 5);
      const detected = detectBankFormat(result.headers);
      setPreview({ headers: result.headers, rows: result.rows, headerRow: result.headerRow });
      setPreset(detected.preset);
      setMapping({ ...detected.mapping, headerRow: result.headerRow });

      if (detected.preset) {
        const kind = detected.preset.accountKind;
        const match = importable.filter((a) =>
          kind === 'CARD' ? a.type === 'CREDIT_CARD' : a.type !== 'CREDIT_CARD',
        );
        if (match.length === 1) setAccountId(match[0]!.id);
      }
    } catch (err) {
      setError(
        err instanceof ParseError
          ? err.message
          : 'Não consegui ler este arquivo. Ele é um CSV ou um OFX?',
      );
    }
  }

  const hasAmount = mapping.amount !== '' || (!!mapping.credit && !!mapping.debit);
  const mappingReady =
    source === 'OFX' || (mapping.date !== '' && mapping.description !== '' && hasAmount);

  async function submit() {
    if (!file || !source || !accountId) return;
    setError(null);

    // Só os campos preenchidos: coluna vazia no JSON viraria "a coluna '' não
    // existe" no worker.
    const columnMapping =
      source === 'CSV'
        ? Object.fromEntries(
            Object.entries(mapping).filter(([, value]) => value !== '' && value !== undefined),
          )
        : undefined;

    try {
      const result = await upload.mutateAsync({ file, accountId, source, columnMapping });
      router.push(`/w/${wsId}/importar/${result.importId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível enviar o arquivo.');
    }
  }

  const fields: Array<[MappingKey, string]> = mapping.credit
    ? [
        ['date', 'Data'],
        ['description', 'Descrição'],
        ['credit', 'Entrada'],
        ['debit', 'Saída'],
        ['externalId', 'Identificador do banco (opcional)'],
      ]
    : [
        ['date', 'Data'],
        ['description', 'Descrição'],
        ['amount', 'Valor'],
        ['externalId', 'Identificador do banco (opcional)'],
      ];

  return (
    <Card>
      <CardTitle>Enviar extrato</CardTitle>
      <CardDescription className="mt-1">
        OFX ou CSV, da conta ou da fatura do cartão. Nada é gravado antes de você revisar.
      </CardDescription>

      <div className="mt-5 space-y-5">
        {error && <Alert tone="error">{error}</Alert>}

        <label
          htmlFor="import-file"
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void onFile(event.dataTransfer.files[0] ?? null);
          }}
          className={cn(
            'flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors',
            dragging
              ? 'border-primary bg-primary-soft'
              : 'border-input hover:border-primary/60 hover:bg-accent/50',
          )}
        >
          <span className="bg-primary-soft text-primary-ink grid size-12 place-items-center rounded-full">
            {file ? (
              <FileText className="size-5" aria-hidden />
            ) : (
              <Upload className="size-5" aria-hidden />
            )}
          </span>
          {file ? (
            <>
              <span className="font-semibold">{file.name}</span>
              <span className="text-muted-foreground text-xs">
                Lido como {source}. Clique ou solte outro arquivo para trocar.
              </span>
            </>
          ) : (
            <>
              <span className="font-semibold">Solte o arquivo aqui ou clique para escolher</span>
              <span className="text-muted-foreground text-xs">
                .ofx ou .csv exportado pelo app ou site do banco
              </span>
            </>
          )}
          <input
            id="import-file"
            type="file"
            accept=".ofx,.csv,.txt"
            onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
            className="sr-only"
          />
        </label>

        {source === 'OFX' && (
          <p className="text-muted-foreground text-sm">
            O OFX já diz o que é cada campo — não há o que mapear.
          </p>
        )}

        {preset && (
          <div className="bg-income-soft flex items-start gap-3 rounded-2xl p-4 text-sm">
            <CheckCircle2 className="text-income mt-0.5 size-5 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">Reconheci o formato: {preset.label}</p>
              <p className="text-muted-foreground mt-0.5">
                {preset.note ?? 'As colunas já estão preenchidas. Confira na prévia abaixo.'}
              </p>
            </div>
          </div>
        )}

        <Select
          label="Conta de destino"
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
        >
          <option value="">Escolha a conta</option>
          {fitting.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>

        {preview && (
          <div className="space-y-4">
            {!preset && (
              <div>
                <p className="text-sm font-semibold">O que é cada coluna</p>
                <p className="text-muted-foreground text-xs">
                  Preenchi o que reconheci. Confira com as primeiras linhas abaixo.
                </p>
              </div>
            )}

            {!preset && (
              <div className="grid gap-3 sm:grid-cols-2">
                {fields.map(([key, label]) => (
                  <Select
                    key={key}
                    label={label}
                    value={mapping[key] ?? ''}
                    onChange={(e) => setMapping((m) => ({ ...m, [key]: e.target.value }))}
                  >
                    <option value="">—</option>
                    {preview.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </Select>
                ))}
              </div>
            )}

            {!preset && (
              <label className="flex items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={mapping.invertSign ?? false}
                  onChange={(e) => setMapping((m) => ({ ...m, invertSign: e.target.checked }))}
                  className="accent-primary mt-0.5 size-4"
                />
                <span>
                  Valores positivos são gastos
                  <span className="text-muted-foreground block text-xs">
                    Marque para extratos de cartão, em que a compra vem sem sinal de menos.
                  </span>
                </span>
              </label>
            )}

            <div className="border-border overflow-x-auto rounded-xl border">
              <table className="w-full text-xs">
                <thead className="bg-muted text-muted-foreground text-left">
                  <tr>
                    {preview.headers.map((header) => (
                      <th key={header} className="px-3 py-2 font-semibold whitespace-nowrap">
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row, i) => (
                    // A chave é o índice de propósito: são as primeiras linhas
                    // de um arquivo, imutáveis, sem id e sem reordenação.
                    <tr key={`linha-${i}`} className="border-border border-t">
                      {preview.headers.map((header, column) => (
                        <td key={header} className="px-3 py-2 whitespace-nowrap">
                          {row[column] ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <Button
          onClick={() => void submit()}
          disabled={!file || !accountId || !mappingReady || upload.isPending}
        >
          <Upload aria-hidden />
          {upload.isPending ? 'Enviando…' : 'Enviar para revisão'}
        </Button>
      </div>
    </Card>
  );
}
