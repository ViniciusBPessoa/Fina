'use client';

/**
 * UC-056 e UC-057 — comprovantes de um lançamento.
 *
 * Só aparece na EDIÇÃO, e não por preguiça: o anexo pertence a uma transação,
 * e num lançamento que ainda não foi salvo não há a que pertencer. Guardar o
 * arquivo em memória para enviá-lo depois criaria um estado em que a pessoa
 * anexou algo que pode nunca chegar ao servidor.
 *
 * O download é um `<a href>` comum para uma rota da API. Parece um link
 * estático e não é: a rota exige sessão e confere o workspace do anexo antes
 * de entregar o arquivo. O cookie viaja porque a origem é a mesma.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AttachmentListResponse } from '@fina/contracts';
import { API_BASE, ApiError, api } from '@/lib/api-client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { TextAction } from '@/components/ui/text-action';

interface Props {
  wsId: string;
  transactionId: string;
  canEdit: boolean;
}

const attachmentsKey = (wsId: string, transactionId: string) =>
  ['workspaces', wsId, 'transactions', transactionId, 'attachments'] as const;

/** `1234567` → `1,2 MB`. Só para a tela. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export function Attachments({ wsId, transactionId, canEdit }: Props) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: attachmentsKey(wsId, transactionId),
    queryFn: () =>
      api.get<AttachmentListResponse>(
        `/workspaces/${wsId}/transactions/${transactionId}/attachments`,
      ),
  });

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: attachmentsKey(wsId, transactionId) });

  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return api.postForm(`/workspaces/${wsId}/transactions/${transactionId}/attachments`, form);
    },
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete<void>(`/workspaces/${wsId}/attachments/${id}`),
    onSuccess: invalidate,
  });

  async function onFile(file: File | null) {
    if (!file) return;
    setError(null);
    try {
      await upload.mutateAsync(file);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível anexar o arquivo.');
    }
  }

  const attachments = list.data?.attachments ?? [];

  return (
    <fieldset className="space-y-2">
      <legend className="text-muted-foreground text-sm">Comprovantes</legend>

      {error && <Alert tone="error">{error}</Alert>}

      {attachments.length > 0 && (
        <ul className="space-y-1">
          {attachments.map((attachment) => (
            <li key={attachment.id} className="flex items-center justify-between gap-3">
              <a
                href={`${API_BASE}/workspaces/${wsId}/attachments/${attachment.id}`}
                className="lk min-w-0"
                download={attachment.fileName}
              >
                {attachment.fileName}
              </a>
              <span className="flex shrink-0 items-center gap-4">
                <span className="text-muted-foreground text-xs">
                  {formatBytes(attachment.sizeBytes)}
                </span>
                {canEdit && (
                  <TextAction
                    aria-label={`Remover ${attachment.fileName}`}
                    onClick={() => remove.mutate(attachment.id)}
                    tone="danger"
                    size="sm"
                  >
                    Remover
                  </TextAction>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
            onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
            aria-label="Anexar comprovante"
            className="min-h-target w-full text-sm"
          />
          <p className="text-muted-foreground text-sm">
            Foto do cupom ou PDF da nota, até 10 MB. {upload.isPending && 'Enviando…'}
          </p>
        </>
      )}
    </fieldset>
  );
}
