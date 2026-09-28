/**
 * Arquivos em disco (§5: disco local, sem S3).
 *
 * Três regras moram aqui, e cada uma existe por um motivo de segurança:
 *
 *   1. **O nome no disco é um UUID.** O nome que o usuário enviou vai só para
 *      o banco, como rótulo. Gravar `../../etc/passwd` ou `extrato .ofx ` com
 *      o nome de origem é travessia de caminho e é o erro clássico de upload.
 *
 *   2. **A extensão vem da lista, não do arquivo.** O que decide é o tipo que
 *      aceitamos, e não o que o nome enviado diz.
 *
 *   3. **O diretório é resolvido uma vez, na subida.** Todo caminho gravado é
 *      montado a partir dele, então nenhum dado do request participa da
 *      construção do caminho.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { resolveStorageRoot } from '@fina/core';
import { loadEnv } from '../config/env';

@Injectable()
export class UploadsService {
  // Ancorado na raiz do monorepo, e não no CWD: a API e o worker rodam em
  // diretórios diferentes em desenvolvimento e precisam do MESMO lugar.
  private readonly root = resolveStorageRoot(loadEnv().UPLOAD_DIR);
  readonly maxBytes = loadEnv().MAX_UPLOAD_MB * 1024 * 1024;

  /** Grava o conteúdo e devolve o caminho RELATIVO à raiz de uploads. */
  async save(content: Buffer, extension: string, folder = 'imports'): Promise<string> {
    const directory = join(this.root, folder);
    await mkdir(directory, { recursive: true });

    const name = `${randomUUID()}.${extension.replace(/[^a-z0-9]/gi, '').toLowerCase()}`;
    await writeFile(join(directory, name), content);

    // Relativo no banco: mover a pasta de uploads não invalida os registros.
    return `${folder}/${name}`;
  }

  async read(storagePath: string): Promise<Buffer> {
    return readFile(this.absolute(storagePath));
  }

  async remove(storagePath: string): Promise<void> {
    await unlink(this.absolute(storagePath)).catch(() => undefined);
  }

  /**
   * O caminho absoluto, recusando qualquer coisa que escape da raiz.
   *
   * O valor vem do banco e foi escrito por nós, mas a checagem fica aqui de
   * qualquer forma: é uma linha, e é a diferença entre um bug num caso de uso
   * futuro e uma leitura de arquivo arbitrário do servidor.
   */
  private absolute(storagePath: string): string {
    const full = resolve(this.root, storagePath);
    if (!full.startsWith(this.root)) {
      throw new Error('Caminho de arquivo fora do diretório de uploads');
    }
    return full;
  }
}
