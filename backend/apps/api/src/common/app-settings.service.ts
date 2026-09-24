import { Injectable } from '@nestjs/common';
import { loadEnv } from '../config/env';

/**
 * Configurações que o admin muda sem redeploy (UC-130).
 *
 * Em memória de propósito nesta etapa: é uma instalação local, e uma tabela de
 * configuração para um único booleano seria cerimônia. A etapa 10, que traz as
 * telas de admin, decide se isso precisa sobreviver a restart.
 *
 * O valor inicial vem do `.env`.
 */
@Injectable()
export class AppSettingsService {
  private allowRegistration: boolean;

  constructor() {
    this.allowRegistration = loadEnv().ALLOW_REGISTRATION;
  }

  get registrationOpen(): boolean {
    return this.allowRegistration;
  }

  setRegistrationOpen(open: boolean): void {
    this.allowRegistration = open;
  }
}
