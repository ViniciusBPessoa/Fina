/**
 * Onde ficam os arquivos (§5: disco local, volume compartilhado API/worker).
 *
 * Existe por causa de um defeito que só aparece em desenvolvimento e que é
 * invisível em código: `UPLOAD_DIR=./data/uploads` é resolvido contra o
 * diretório de TRABALHO de cada processo. Em produção os dois sobem com
 * `/app` como CWD e o caminho coincide; em desenvolvimento a API roda em
 * `backend/apps/api` e o worker em `backend/apps/worker`, então a API grava o
 * extrato numa pasta e o worker procura noutra. O sintoma é o pior possível —
 * "arquivo não pôde ser lido" —, e ele não aponta para a causa.
 *
 * A âncora é a RAIZ DO MONOREPO, achada subindo até o `pnpm-workspace.yaml`.
 * Dentro do contêiner esse arquivo não existe, a busca termina sem achar e o
 * caminho volta a ser relativo ao CWD, que é exatamente o comportamento certo
 * lá: `/app/data/uploads`, o volume montado nos dois serviços.
 *
 * Caminho absoluto no `.env` continua valendo e ganha de tudo — é o que uma
 * instalação com disco separado vai querer.
 */

import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

const WORKSPACE_MARKER = 'pnpm-workspace.yaml';

/** Sobe do diretório atual até achar a raiz do monorepo. `null` se não achar. */
function findRepoRoot(start: string = process.cwd()): string | null {
  let current = resolve(start);

  for (;;) {
    if (existsSync(resolve(current, WORKSPACE_MARKER))) return current;

    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export function resolveStorageRoot(configured: string): string {
  if (isAbsolute(configured)) return configured;

  const root = findRepoRoot();
  return root ? resolve(root, configured) : resolve(configured);
}
