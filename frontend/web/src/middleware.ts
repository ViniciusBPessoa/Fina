import { NextResponse, type NextRequest } from 'next/server';

/**
 * Checagem leve: se não há cookie de sessão, manda para o login sem nem tentar
 * a API. A AUTORIDADE continua sendo a API — este middleware só evita a tela
 * piscar e uma chamada garantida a falhar (§11).
 *
 * ETAPA 1: nenhuma rota é protegida ainda; a lista abre na etapa 2.
 */
const PROTECTED_PREFIXES: string[] = [];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const needsAuth = PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!needsAuth) return NextResponse.next();

  const hasSession = request.cookies.has('fina_access');
  if (hasSession) return NextResponse.next();

  const login = new URL('/login', request.url);
  login.searchParams.set('next', pathname);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api).*)'],
};
