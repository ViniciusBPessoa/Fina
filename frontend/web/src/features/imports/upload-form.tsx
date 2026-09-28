'use client';

/**
 * UC-106 e UC-107 — enviar o extrato.
 *
 * O preview do CSV é feito **no browser, com o mesmo `@fina/parsers` que o
 * worker usa** (§19.1). É a única forma de a tela de mapeamento ser honesta:
 * com dois parsers diferentes, a pessoa escolheria as colunas olhando um
 * resultado e importaria outro. O arquivo nem sai da máquina enquanto ela
 * decide — o que também evita subir um arquivo que ela vai descartar.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Upload } from 'lucide-react';
import type { Account } from '@fina/contracts';
import { ParseError, previewCsv } from '@fina/parsers';
import { ApiError } from '@/lib/api-client';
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
}

/** Palpites de coluna, pelos nomes que os bancos daqui costumam usar. */
const GUESSES: Record<'date' | 'amount' | 'description', string[]> = {
  date: ['data', 'date', 'data lancamento', 'dt'],
  amount: ['valor', 'amount', 'vlr', 'montante'],
  description: ['descricao', 'descrição', 'historico', 'histórico', 'description', 'memo'],
};

function guess(headers: string[], kind: keyof typeof GUESSES): string {
  const normalized = headers.map((h) => h.trim().toLowerCase());
  for (const candidate of GUESSES[kind]) {
    const at = normalized.findIndex((h) => h.includes(candidate));
    if (at >= 0) return headers[at]!;
  }
  return '';
}

export function UploadForm({ wsId, accounts }: Props) {
  const router = useRouter();
  const upload = useUploadImport(wsId);

  const [file, setFile] = useState<File | null>(null);
  const [accountId, setAccountId] = useState('');
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [mapping, setMapping] = useState({ date: '', amount: '', description: '', externalId: '' });
  const [error, setError] = useState<string | null>(null);

  const source: 'OFX' | 'CSV' | null = file
    ? file.name.toLowerCase().endsWith('.ofx')
      ? 'OFX'
      : 'CSV'
    : null;

  // Cartão fica de fora: o extrato de cartão é a fatura, e ela nasce das
  // compras. Importar um extrato de cartão como se fosse conta criaria
  // lançamentos fora de qualquer fatura.
  const importable = accounts.filter((a) => !a.archivedAt && a.type !== 'CREDIT_CARD');

  async function onFile(chosen: File | null) {
    setError(null);
    setPreview(null);
    setFile(chosen);
    if (!chosen) return;

    if (chosen.name.toLowerCase().endsWith('.ofx')) return;

    try {
      const text = await chosen.text();
      const result = previewCsv(text, 5);
      setPreview({ headers: result.headers, rows: result.rows });
      setMapping({
        date: guess(result.headers, 'date'),
        amount: guess(result.headers, 'amount'),
        description: guess(result.headers, 'description'),
        externalId: '',
      });
    } catch (err) {
      setError(
        err instanceof ParseError
          ? err.message
          : 'Não consegui ler este arquivo. Ele é um CSV ou um OFX?',
      );
    }
  }

  const mappingReady =
    source === 'OFX' ||
    (mapping.date !== '' && mapping.amount !== '' && mapping.description !== '');

  async function submit() {
    if (!file || !source || !accountId) return;
    setError(null);

    try {
      const result = await upload.mutateAsync({
        file,
        accountId,
        source,
        columnMapping:
          source === 'CSV'
            ? {
                date: mapping.date,
                amount: mapping.amount,
                description: mapping.description,
                ...(mapping.externalId ? { externalId: mapping.externalId } : {}),
              }
            : undefined,
      });
      router.push(`/w/${wsId}/importar/${result.importId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível enviar o arquivo.');
    }
  }

  return (
    <Card>
      <CardTitle>Enviar extrato</CardTitle>
      <CardDescription className="mt-1">
        OFX ou CSV. Nada é gravado antes de você revisar.
      </CardDescription>

      <div className="mt-4 space-y-4">
        {error && <Alert tone="error">{error}</Alert>}

        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="import-file">
            Arquivo
          </label>
          <input
            id="import-file"
            type="file"
            accept=".ofx,.csv,.txt"
            onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
            className="border-border bg-card w-full rounded-md border px-3 py-2 text-sm"
          />
          {source && (
            <p className="text-muted-foreground text-xs">
              Lido como {source}
              {source === 'OFX' && ' — o OFX já diz o que é cada campo, não há o que mapear.'}
            </p>
          )}
        </div>

        <Select
          label="Conta de destino"
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
        >
          <option value="">Escolha a conta</option>
          {importable.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>

        {preview && (
          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium">O que é cada coluna</p>
              <p className="text-muted-foreground text-xs">
                Preenchi o que reconheci. Confira com as primeiras linhas abaixo.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['date', 'Data'],
                  ['amount', 'Valor'],
                  ['description', 'Descrição'],
                  ['externalId', 'Identificador do banco (opcional)'],
                ] as const
              ).map(([key, label]) => (
                <Select
                  key={key}
                  label={label}
                  value={mapping[key]}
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

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-border text-muted-foreground border-b text-left">
                  <tr>
                    {preview.headers.map((header) => (
                      <th key={header} className="px-2 py-1.5 font-medium">
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row, i) => (
                    // A chave é o índice de propósito: são as primeiras linhas
                    // de um arquivo, imutáveis, sem id e sem reordenação.
                    <tr key={`linha-${i}`} className="border-border border-b last:border-0">
                      {preview.headers.map((header, column) => (
                        <td key={header} className="px-2 py-1.5">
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
          <Upload className="mr-2 size-4" aria-hidden />
          {upload.isPending ? 'Enviando…' : 'Enviar para revisão'}
        </Button>
      </div>
    </Card>
  );
}
