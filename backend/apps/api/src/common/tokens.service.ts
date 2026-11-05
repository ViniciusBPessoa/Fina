/**
 * Access token e cookies (§10.2).
 *
 * O desenho tem duas peças com prazos bem diferentes, e a razão importa:
 *
 *  · **Access JWT, 15 minutos.** Assinado, sem consulta ao banco — é o que
 *    torna cada request barato. Em compensação é IRREVOGÁVEL até expirar, e
 *    por isso dura pouco.
 *  · **Refresh opaco, 30 dias.** Não carrega informação nenhuma: é só uma
 *    chave para uma linha em `Session`, que pode ser revogada a qualquer
 *    momento. É o que dá poder de "encerrar esta sessão" de verdade.
 *
 * O papel de workspace NÃO entra no token, de propósito: se entrasse, remover
 * alguém de um espaço só teria efeito quando o token dele expirasse (§10.2).
 */

import { Injectable } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import type { CookieOptions, Response } from 'express';
import { loadEnv } from '../config/env';

export const ACCESS_COOKIE = 'fina_access';
export const REFRESH_COOKIE = 'fina_refresh';

export interface AccessPayload {
  sub: string;
  email: string;
  role: 'ADMIN' | 'USER';
  /**
   * Id da sessão que emitiu este token.
   *
   * Existe para a tela de dispositivos conseguir marcar "este aqui" (UC-007).
   * O caminho óbvio seria comparar o refresh token, mas ele tem
   * `Path=/api/v1/auth` e por isso NÃO é enviado para `/me/sessions` — e essa
   * restrição é justamente a proteção que não se quer abrir mão. O id da
   * sessão não é segredo: conhecê-lo não autentica ninguém.
   */
  sid: string;
}

@Injectable()
export class TokensService {
  private readonly env = loadEnv();

  sign(payload: AccessPayload): string {
    return jwt.sign(payload, this.env.JWT_SECRET, {
      expiresIn: this.env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
    });
  }

  /** Devolve `null` em vez de lançar: token inválido é 401, não erro de sistema. */
  verify(token: string): AccessPayload | null {
    try {
      return jwt.verify(token, this.env.JWT_SECRET) as AccessPayload;
    } catch {
      return null;
    }
  }

  /**
   * `Path` é a peça de segurança menos óbvia aqui, e a que mais deu trabalho.
   *
   * O **access** vale em `/` inteiro. Poderia parecer melhor prendê-lo em
   * `/api`, mas aí ele deixa de ser enviado nas requisições de PÁGINA — e o
   * `middleware.ts` do Next, que decide entre mostrar a tela e mandar para o
   * login, passa a nunca enxergar sessão nenhuma. O resultado é uma aplicação
   * que responde certo por `curl` e é inutilizável no browser. Foi exatamente
   * o que aconteceu aqui.
   *
   * O **refresh** continua preso em `/api/v1/auth`, e é nele que a restrição
   * paga: ele é a credencial de 30 dias, e assim não trafega em nenhuma outra
   * chamada. O access dura 15 minutos.
   *
   * `httpOnly` impede o JavaScript de ler os dois em qualquer caso;
   * `SameSite=Lax` cobre CSRF nas navegações normais.
   */
  private cookieBase(res: Response): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.isSecure(res),
    };
  }

  /**
   * `Secure` quando o browser falou HTTPS (ver `COOKIE_SECURE` no env).
   *
   * `req.secure` só reflete o `X-Forwarded-Proto` do proxy do Next porque o
   * `main.ts` liga o `trust proxy` para endereços de rede privada.
   */
  private isSecure(res: Response): boolean {
    if (this.env.COOKIE_SECURE === 'true') return true;
    if (this.env.COOKIE_SECURE === 'false') return false;
    return res.req?.secure ?? false;
  }

  setAuthCookies(res: Response, accessToken: string, refreshToken: string, expiresAt: Date): void {
    res.cookie(ACCESS_COOKIE, accessToken, {
      ...this.cookieBase(res),
      path: '/',
    });

    res.cookie(REFRESH_COOKIE, refreshToken, {
      ...this.cookieBase(res),
      path: '/api/v1/auth',
      expires: expiresAt,
    });
  }

  clearAuthCookies(res: Response): void {
    res.clearCookie(ACCESS_COOKIE, { ...this.cookieBase(res), path: '/' });
    res.clearCookie(REFRESH_COOKIE, { ...this.cookieBase(res), path: '/api/v1/auth' });
  }

  get refreshTtlDays(): number {
    return this.env.REFRESH_TTL_DAYS;
  }
}
