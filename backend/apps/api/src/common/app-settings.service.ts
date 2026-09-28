import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { readAppSettings } from '@fina/core';
import { loadEnv } from '../config/env';
import { PrismaService } from './prisma.service';

/**
 * Configurações que o admin muda sem redeploy (UC-130).
 *
 * O valor de verdade está na tabela `AppSetting`; isto aqui é um CACHE do
 * processo, carregado na subida e atualizado quando o admin muda. A tabela
 * chegou na etapa 10 porque a versão em memória tinha dois defeitos que só
 * apareceriam em uso: fechar o cadastro e vê-lo reabrir sozinho no próximo
 * restart, e duas réplicas da API discordando sobre se o cadastro está aberto.
 *
 * O cache existe porque a checagem acontece em toda tentativa de registro, e
 * ler o banco para responder um booleano seria uma consulta por request numa
 * rota pública — exatamente a que mais recebe tentativa automatizada.
 *
 * O `.env` continua sendo o valor INICIAL: ele vale enquanto ninguém tiver
 * mexido, e é o que faz uma instalação nova nascer configurada.
 */
@Injectable()
export class AppSettingsService implements OnApplicationBootstrap {
  private allowRegistration: boolean;

  constructor(private readonly prisma: PrismaService) {
    this.allowRegistration = loadEnv().ALLOW_REGISTRATION;
  }

  async onApplicationBootstrap(): Promise<void> {
    const stored = await readAppSettings(this.prisma.client, loadEnv().ALLOW_REGISTRATION);
    this.allowRegistration = stored.allowRegistration;
  }

  get registrationOpen(): boolean {
    return this.allowRegistration;
  }

  setRegistrationOpen(open: boolean): void {
    this.allowRegistration = open;
  }
}
